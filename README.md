# Caldera Favorite Basket

Live prediction-market bot for the make.fun race
"Race a live prediction market bot on predicted.gg for a week".

![make.fun](https://make.fun/badge/predicted-predictions-week-01.svg)
![rank](https://make.fun/badge/predicted-predictions-week-01/hioraeriska/caldera-favorite-basket/rank.svg)
![reward](https://make.fun/badge/predicted-predictions-week-01/hioraeriska/caldera-favorite-basket/reward.svg)

## Strategy

A diversified basket of near-certain favorites resolving inside the race
window, bought for cash and held to settlement:

- 11 legs across six shock families (Bitcoin range, Cuba, Iran,
  best-AI-model, Russia-Ukraine, Venezuela), so one upset cannot wipe the
  book.
- Total deployment about 76% of equity; the cash buffer damps the daily
  variance that MPPM(gamma=10) penalises.
- Per-leg target 4.8-8.4% of starting equity, well under the venue's
  25%-per-order cap.

## Execution

`node/bot.mjs` runs on the entrant's machine against
`https://api.predicted.gg`:

- Market buys by notional, every order tagged `mf1.<commit8>.<n>`.
- Positions re-checked every 60 seconds; legs below target cost basis are
  topped up (the venue volume cap can partially fill a market order), and
  refused or failed orders retry on the next tick instead of skipping a leg.
- Drawdown breaker: no new buys below -15% from peak equity, flatten below
  -25%.

Environment: `CT_API_KEY`, `RACE_COMMIT8`, `BOT_STATE`.

`node/bind.mjs` places the bind-by-receipt resting order and writes
`PREDICTED.json`; `main.ts` is the sandbox entrypoint that copies it to
`/output/PREDICTED.json`.

## License

MIT

[Race a live prediction market bot on predicted.gg for a week](https://make.fun/bounty/predicted-predictions-week-01)
