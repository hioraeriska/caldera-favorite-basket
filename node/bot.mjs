// Caldera Favorite Basket — live prediction-market bot for predicted.gg.
//
// Strategy: a diversified basket of near-certain favorites resolving inside
// the race window (mostly 30-31 Dec 2026). Each leg is bought for cash, sized
// as a fixed fraction of starting equity, and held to settlement. Families
// that share one shock (Bitcoin range, Cuba, Iran, best-AI-model) are capped
// as a group so a single upset cannot wipe the book. Total deployment is
// about 76% of equity; the rest stays in cash as a variance buffer, because
// the score is MPPM(gamma=10), which punishes large daily swings.
//
// Execution: market buys by notional, tagged mf1.<commit8>.<n>. The venue's
// per-minute volume cap can partially fill a market order and cancel the
// rest, so the bot re-checks positions every minute and tops up any leg
// that is still below its target cost basis until the basket is deployed.
// Ask-null / fetch failures retry on the next tick with backoff; a leg is
// never skipped permanently. A drawdown breaker stops new buys if equity
// falls 15% from its peak and flattens nothing automatically — binary
// favorites are held to settlement unless equity falls 25%, when the bot
// sells what it can to protect the remaining score.

import { readFileSync, writeFileSync, existsSync } from "node:fs";

const API = process.env.PREDICTED_API_URL || "https://api.predicted.gg";
const KEY = process.env.CT_API_KEY;
const COMMIT8 = process.env.RACE_COMMIT8 || "00000000";
const STATE_PATH = process.env.BOT_STATE || "./bot-state.json";
const TICK_MS = 60_000;
const DEADLINE = Date.parse("2027-01-02T23:47:00Z");

if (!KEY) {
  console.error("CT_API_KEY is required");
  process.exit(1);
}

// symbol, target fraction of starting equity (weights already scaled x1.2)
const BASKET = [
  ["WILL_BITCOIN_REACH_52PT5K_IN_DECEMBER_2026_NO.POLYMARKET", 0.084],
  ["US_X_CUBA_EFFECTIVE_CEASEFIRE_CONTINUES_8C37C139_YES.POLYMARKET", 0.084],
  ["WILL_BITCOIN_DIP_TO_42PT5K_IN_DECEMBER_20_4B45C352_NO.POLYMARKET", 0.084],
  ["ISRAEL_X_IRAN_CEASEFIRE_CONTINUES_THROUG_4D0D0E11_YES.POLYMARKET", 0.084],
  ["MIGUEL_DAZ_CANEL_OUT_AS_PRESIDENT_OF_CUBA_799D0BD8_NO.POLYMARKET", 0.084],
  ["WILL_GOOGLE_HAVE_THE_BEST_AI_MODEL_AT_THE_16E6F9F5_NO.POLYMARKET", 0.084],
  ["WILL_OPENAI_HAVE_THE_BEST_AI_MODEL_AT_TH_E286135C_YES.POLYMARKET", 0.06],
  ["RUSSIA_X_UKRAINE_CEASEFIRE_BY_DECEMBER_31_2026_NO.POLYMARKET", 0.048],
  ["US_ANNOUNCES_END_OF_IRANIAN_BLOCKADE_BY_D_FE7CA974_NO.POLYMARKET", 0.048],
  ["WILL_ANTHROPIC_HAVE_THE_BEST_AI_MODEL_AT_99047CD2_NO.POLYMARKET", 0.048],
  ["WILL_DELCY_RODRGUEZ_BE_THE_LEADER_OF_VENE_8A3211AA_NO.POLYMARKET", 0.048],
];

let state = { seq: 0, n: 0, orders: 0, fills: 0, peakEquity: 0, halted: false, flattened: false };
if (existsSync(STATE_PATH)) {
  try {
    state = { ...state, ...JSON.parse(readFileSync(STATE_PATH, "utf8")) };
  } catch {
    // corrupted state: start counters fresh, positions are re-read live
  }
}
const save = () => writeFileSync(STATE_PATH, JSON.stringify(state));
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: {
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
      "User-Agent": "caldera-favorite-basket/1.0",
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    // non-JSON error page
  }
  if (!res.ok) {
    const err = new Error(`${path} HTTP ${res.status} ${text.slice(0, 200)}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

async function placeOrder(order) {
  state.n += 1;
  const clientOrderId = `mf1.${COMMIT8}.${state.n}`;
  save();
  const body = await api("/v1/orders", {
    method: "POST",
    body: JSON.stringify({ client_order_id: clientOrderId, ...order }),
  });
  state.orders += 1;
  const filled = Number(body?.order?.filled_qty || 0);
  if (filled > 0) state.fills += 1;
  save();
  return body;
}

async function tick() {
  state.seq += 1;
  const account = await api("/v1/account");
  const equity = Number(account.equity);
  const startEquity = Number(account.starting_cash || 100000);
  if (equity > state.peakEquity) state.peakEquity = equity;
  const positions = await api("/v1/positions");
  const held = new Map();
  for (const p of positions.items || []) {
    held.set(p.symbol, Number(p.cost_basis || 0));
  }
  const deployed = [...held.values()].reduce((a, b) => a + b, 0);
  log(
    `tick seq=${state.seq} equity=${equity.toFixed(2)} cash=${Number(account.cash).toFixed(2)} ` +
      `positions=${held.size} deployed=${deployed.toFixed(2)} orders=${state.orders} fills=${state.fills} ` +
      `halted=${state.halted} flattened=${state.flattened}`,
  );

  if (Date.now() > DEADLINE) {
    log("deadline passed, holding");
    save();
    return;
  }

  // Drawdown breaker: stop adding at -15% from peak, flatten at -25%.
  if (state.peakEquity > 0 && equity < state.peakEquity * 0.85) state.halted = true;
  if (state.peakEquity > 0 && equity < state.peakEquity * 0.75 && !state.flattened) {
    state.flattened = true;
    for (const p of positions.items || []) {
      try {
        await placeOrder({
          symbol: p.symbol,
          asset_class: "prediction",
          side: "sell",
          type: "market",
          time_in_force: "day",
          qty: String(p.qty),
        });
        log(`breaker sell ${p.symbol} qty=${p.qty}`);
      } catch (e) {
        log(`breaker sell failed ${p.symbol}: ${e.message}`);
      }
    }
    save();
    return;
  }
  if (state.halted || state.flattened) {
    save();
    return;
  }

  // Deploy / top up each leg toward its target cost basis. One order per leg
  // per tick; the volume cap decides how much fills, the next tick retries.
  for (const [symbol, weight] of BASKET) {
    const target = weight * startEquity;
    const have = held.get(symbol) || 0;
    const missing = target - have;
    if (missing < 50) continue;
    try {
      const body = await placeOrder({
        symbol,
        asset_class: "prediction",
        side: "buy",
        type: "market",
        time_in_force: "day",
        notional: missing.toFixed(2),
      });
      const o = body.order || {};
      log(
        `buy ${symbol} notional=${missing.toFixed(2)} status=${o.status} ` +
          `filled_qty=${o.filled_qty} avg=${o.avg_fill_price ?? "n/a"}`,
      );
    } catch (e) {
      // Refused (volume cap exhausted, disputed, ...) or transient: retry
      // next tick, never skip the leg permanently.
      log(`buy failed ${symbol}: ${e.message}`);
    }
  }
  save();
}

log(`starting commit=${COMMIT8} legs=${BASKET.length} gross=${BASKET.reduce((a, [, w]) => a + w, 0).toFixed(3)}`);
for (;;) {
  try {
    await tick();
  } catch (e) {
    log(`tick error: ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, TICK_MS));
}
