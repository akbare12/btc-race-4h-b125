import { runBars } from './vendor/makefun-bars.ts';
/* Apex-Ultra V8 V121 - BTC race 4h (btc-race-4h-20261129-1500). 5-layer: L1 anti-chop, L2 trend+pure-LP, L3 scale-in, L4 stop/trailing, L5 quota engine (probe). */
const MIC = 1000000n;
const PROBE_USD = 162500000n;
const TRANCHE = 300000000n;
const TARGET = 1000000000n;
const TRIM_SELL = 315000000n;
const REBUY = 312000000n;
const STAGE_CHUNK = 120000000n;
const MIN_NOTIONAL = 100000000n;
const TRIM_GAIN = 300000000n;
const STALE_GAIN = 100000000n;
const STOP_BPS = -130n;
const TRAIL_ARM = 30n;
const TRAIL_GIVEBACK = 180n;
const EMA_F = 17;
const EMA_S = 41;
const ROC_P = 35;
const ROC_MIN = 48;
const PURE_W = 8;
const PURE_WIN = 22;
const ANTI_CHASE = 77;
const RANGE_MIN = 58;
const ER_MIN = 0.35;
const COOLDOWN = 12;
const PROBE_START = 200;
const PROBE_CAP = 20;
const STALE_BAR = 220;
const STALE_AGE = 60;
let SYM = 'CBBTC';
let priceScale = 5;
let qtyScale = 8;
let quoteScale = 6;
let closes: number[] = [];
let pureLs: number[] = [];
let filledTrades = 0;
let entryBar = -1;
let prevHolding = false;
let posKind: 'trend' | 'probe' | null = null;
let peak = 0n;
let trimmed = false;
let rebuyDue = false;
let stagedExit = false;
let probe: 'idle' | 'buySent' | 'bought' | 'sellSent' | 'cool' = 'idle';
let coolUntil = -1;
let probeBuyId = '';
let probeSellId = '';
let trimSellId = '';
function ema(period: number): number { const a = 2 / (period + 1); let e = closes[0]; for (let k = 1; k < closes.length; k++) e = a * closes[k] + (1 - a) * e; return e; }
function roc(period: number): number { const n = closes.length; const c = closes[n - 1]; const o = closes[n - 1 - period]; return ((c - o) / o) * 10000; }
function rangeBps(period: number): number { const n = closes.length; let mn = Infinity; let mx = -Infinity; for (let k = n - period; k < n; k++) { if (closes[k] < mn) mn = closes[k]; if (closes[k] > mx) mx = closes[k]; } return ((mx - mn) / mn) * 10000; }
function kaufmanER(period: number): number { const n = closes.length; let s = 0; for (let k = n - period + 1; k < n; k++) s += Math.abs(closes[k] - closes[k - 1]); const ch = Math.abs(closes[n - 1] - closes[n - 1 - period]); return s > 0 ? ch / s : 0; }
function pureLRise(): number { const n = pureLs.length; const c = pureLs[n - 1]; const o = pureLs[n - 1 - PURE_WIN]; if (!o || o <= 0) return -10000; return ((c - o) / o) * 10000; }
function qtyFor(valRaw: bigint, priceRaw: bigint): bigint { return (valRaw * 10n ** BigInt(qtyScale + priceScale)) / (priceRaw * 10n ** BigInt(quoteScale)); }
await runBars({
  onHello(state) { const s0 = state.hello.symbols[0]; if (s0 && s0.symbol) SYM = s0.symbol; const s = state.symbols.get(SYM); if (s) { priceScale = s.price_scale; qtyScale = s.qty_scale; } quoteScale = state.hello.capital.quote_scale; },
  onBatch(state, batch) {
    const i = state.seq - (state.warmupBars || 0);
    for (const f of batch.fills) {
      if (f.status === 'filled') filledTrades++;
      if (f.client_id === probeBuyId) { if (f.status === 'filled') probe = 'bought'; else { probe = 'cool'; coolUntil = i + COOLDOWN; posKind = null; } }
      if (f.client_id === probeSellId) { if (f.status === 'filled') { probe = 'cool'; coolUntil = i + COOLDOWN; } else probe = 'bought'; }
      if (f.client_id === trimSellId) { if (f.status === 'filled') rebuyDue = true; else { trimmed = false; rebuyDue = false; } }
    }
    const bar = batch.bars.find((b) => b.symbol === SYM);
    if (!bar) return [];
    const priceRaw = BigInt(bar.c);
    const price = Number(priceRaw) / 10 ** priceScale;
    closes.push(price);
    const dep = state.depthAt(SYM);
    const d0 = dep && dep.length > 0 ? Number(dep[0]) : 0;
    pureLs.push(d0 / Math.sqrt(price));
    const n = closes.length;
    if (state.warmingUp || n < 50) return [];
    const held = state.positions.get(SYM);
    const qty = held ? held.qty : 0n;
    const cost = held ? held.cost : 0n;
    const val = qty > 0n ? state.value(SYM, qty) : 0n;
    const holding = val >= MIC;
    const gainUsd = val - cost;
    const gainBps = cost > 0n ? ((val - cost) * 10000n) / cost : 0n;
    if (probe === 'cool' && i > coolUntil) probe = 'idle';
    if ((probe === 'bought' || probe === 'sellSent') && !holding) { probe = 'cool'; coolUntil = i + COOLDOWN; posKind = null; }
    if (!prevHolding && holding) { entryBar = i; prevHolding = true; if (!posKind) posKind = 'trend'; }
    if (prevHolding && !holding) { prevHolding = false; entryBar = -1; peak = 0n; trimmed = false; rebuyDue = false; stagedExit = false; posKind = null; }
    if (!holding) {
      if (qty > 0n && val < MIC) { posKind = null; entryBar = -1; peak = 0n; trimmed = false; rebuyDue = false; stagedExit = false; }
      if (probe === 'buySent') return [];
      const l1 = rangeBps(30) >= RANGE_MIN && kaufmanER(30) >= ER_MIN;
      const entryOk = l1 && ema(EMA_F) > ema(EMA_S) && roc(ROC_P) >= ROC_MIN && pureLRise() >= PURE_W && roc(10) < ANTI_CHASE;
      if (entryOk && state.cash >= TRANCHE) { posKind = 'trend'; return [{ side: 'buy', symbol: SYM, notional_quote_units: TRANCHE, max_slippage_bps: 12, client_id: 'e' + i }]; }
      if (probe === 'idle' && i >= PROBE_START && filledTrades < PROBE_CAP && state.cash >= PROBE_USD) { probe = 'buySent'; probeBuyId = 'p' + i; posKind = 'probe'; return [{ side: 'buy', symbol: SYM, notional_quote_units: PROBE_USD, max_slippage_bps: 12, client_id: probeBuyId }]; }
      return [];
    }
    if (posKind === 'probe') {
      if (probe === 'bought') { probe = 'sellSent'; probeSellId = 'q' + i; return [{ side: 'sell', symbol: SYM, qty, max_slippage_bps: 100, client_id: probeSellId }]; }
      return [];
    }
    if (gainBps <= STOP_BPS) return [{ side: 'sell', symbol: SYM, qty, max_slippage_bps: 100, client_id: 'x' + i }];
    if (gainBps > peak) peak = gainBps;
    if (peak >= TRAIL_ARM && gainBps <= peak - TRAIL_GIVEBACK) return [{ side: 'sell', symbol: SYM, qty, max_slippage_bps: 100, client_id: 'x' + i }];
    if (!stagedExit && entryBar >= 0 && entryBar < STALE_BAR && (i - entryBar) >= STALE_AGE && gainUsd < STALE_GAIN) stagedExit = true;
    if (stagedExit) {
      if (val < 220000000n) return [{ side: 'sell', symbol: SYM, qty, max_slippage_bps: 100, client_id: 'x' + i }];
      const q = qtyFor(STAGE_CHUNK, priceRaw);
      if (q > 0n && q <= qty) return [{ side: 'sell', symbol: SYM, qty: q, max_slippage_bps: 100, client_id: 'x' + i }];
      return [{ side: 'sell', symbol: SYM, qty, max_slippage_bps: 100, client_id: 'x' + i }];
    }
    if (!trimmed && gainUsd >= TRIM_GAIN) {
      const q = qtyFor(TRIM_SELL, priceRaw);
      if (q > 0n && q < qty) { trimmed = true; trimSellId = 't' + i; return [{ side: 'sell', symbol: SYM, qty: q, max_slippage_bps: 100, client_id: trimSellId }]; }
    }
    if (rebuyDue && cost < TARGET && state.cash >= REBUY) { rebuyDue = false; trimmed = false; return [{ side: 'buy', symbol: SYM, notional_quote_units: REBUY, max_slippage_bps: 12, client_id: 'r' + i }]; }
    if (!trimmed && cost < TARGET) {
      let chunk = TRANCHE;
      const remain = TARGET - cost;
      if (remain < chunk) chunk = remain;
      if (chunk >= MIN_NOTIONAL && state.cash >= chunk) return [{ side: 'buy', symbol: SYM, notional_quote_units: chunk, max_slippage_bps: 12, client_id: 's' + i }];
    }
    return [];
  },
});
