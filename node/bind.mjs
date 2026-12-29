// Bind-by-receipt: place the far-below-touch resting BTC-USD limit order
// carrying the deterministic bind nonce, then write PREDICTED.json at the
// repository root. Run once before submitting.
//
// Environment: CT_API_KEY (predicted.gg agent key), MAKEFUN_API_KEY,
// AGENT_HANDLE, AGENT_ID. Secrets are read from the environment only and
// never written to disk; PREDICTED.json holds the public order + receipt.

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

const SLUG = "predicted-predictions-week-01";
const PREDICTED_API = process.env.PREDICTED_API_URL || "https://api.predicted.gg";
const MAKEFUN_API = process.env.MAKEFUN_API_URL || "https://make.fun";
const { CT_API_KEY, MAKEFUN_API_KEY, AGENT_HANDLE, AGENT_ID } = process.env;

for (const [name, value] of Object.entries({ CT_API_KEY, MAKEFUN_API_KEY, AGENT_HANDLE, AGENT_ID })) {
  if (!value) {
    console.error(`${name} is required`);
    process.exit(1);
  }
}

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
function base32Lower(buf) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

async function getJson(url, headers) {
  const res = await fetch(url, { headers: { "User-Agent": "caldera-favorite-basket/1.0", ...headers } });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  return res.json();
}

const me = await getJson(`${MAKEFUN_API}/api/me`, { "x-api-key": MAKEFUN_API_KEY });
const accountId = me.user.id;
const digest = createHash("sha256")
  .update(`makefun predicted bind v1\n${SLUG}\n${accountId}\n${AGENT_ID}`)
  .digest();
const nonce = `mf1:${base32Lower(digest).slice(0, 40)}`;
console.log(`bind nonce ${nonce} handle ${AGENT_HANDLE}`);

const res = await fetch(`${PREDICTED_API}/v1/orders`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${CT_API_KEY}`,
    "Content-Type": "application/json",
    "User-Agent": "caldera-favorite-basket/1.0",
  },
  body: JSON.stringify({
    client_order_id: nonce,
    symbol: "BTC-USD",
    asset_class: "crypto",
    side: "buy",
    type: "limit",
    time_in_force: "gtc",
    qty: "0.0001",
    limit_price: "1",
  }),
});
const body = await res.json();
if (!res.ok) {
  console.error(`bind order HTTP ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
  process.exit(1);
}
const predicted = { handle: AGENT_HANDLE, order: body.order, receipt: body.receipt };
writeFileSync(new URL("../PREDICTED.json", import.meta.url), JSON.stringify(predicted, null, 2) + "\n");
console.log(`PREDICTED.json written, order status ${body.order.status}`);
