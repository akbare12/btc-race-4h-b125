# Apex-Ultra V8 V121 — BTC race bot (btc-race-4h-20261129-1500)

5-layer Apex-Ultra V8 bot for the make.fun BTC race 4h competition
`btc-race-4h-20261129-1500` ($100 top-50, race live 22:15–02:15 WIB).

## Architecture

- **L1 Anti-Chop:** block trend entry when 30-bar range < 58 bps or Kaufman
  ER(30) < 0.35.
- **L2 Trend + Pure-LP:** EMA 17 > EMA 41, ROC(35) >= +48 bps, pureL
  (c_depth / sqrt(close)) rising >= +8 bps over 22 bars, anti-chase
  ROC(10) < +77 bps.
- **L3 Scale-in:** $300 chunks per bar up to $1000 target cost, buy
  max_slippage_bps 12.
- **L4 Stops:** initial stop -130 bps; trailing arms at peak gain +30 bps,
  exits on 180 bps giveback from peak; staged exit in $120 chunks;
  sell max_slippage_bps 100.
- **L5 Quota Engine:** from scored bar 200, while filled trades < 20:
  flat -> micro-probe $162.50 (buy t, sell t+1, cooldown 12 bars);
  winning hold (gain >= $300) -> trim $315 then re-buy $312; stale hold
  (entered before bar 220, held >= 60 bars, gain < $100) -> staged exit.
  Probe guard: no orders while a probe buy is in-flight.

## Grade-local

- Pending — see grade log after first run.
