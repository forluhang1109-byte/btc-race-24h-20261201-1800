// Donchian breakout bot for the BTC 24h race (single symbol: CBBTC, long only).
//
// This batch of bars is traded one minute at a time:
// - Entry: the latest close breaks above the highest close of the previous
//   180 one-minute bars (a 3-hour high). Full cash in, one position at a time.
// - Exit: trailing stop 1% below the highest close seen since entry, or the
//   close falls below the lowest close of the previous 180 bars. Full size out.
// - At most one round trip per signal, so the ~26-40 bps round-trip fees at
//   this pool depth are only paid on moves that clear them.
//
// Parameters were picked on the frozen dev window (2026-11-30 18:00 ->
// 2026-12-01 18:00 UTC): the 170-190 bar lookback with a 1% trail forms a
// plateau (net +$26.77 at 180 bars, 4 trades, max drawdown 1.33%); the
// 180-bar midpoint is used rather than the plateau peak, and no parameter
// is tuned to a single bar.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const LOOKBACK = 180;
const TRAIL_BPS = 100n; // 1% trailing stop
const MAX_SLIPPAGE_BPS = 10_000;

const closes: bigint[] = [];
let peak: bigint | null = null;

/** Highest and lowest of the LOOKBACK closes before the latest one. */
function priorRange(): { hi: bigint; lo: bigint } {
  let hi = closes[closes.length - LOOKBACK - 1];
  let lo = hi;
  for (let i = closes.length - LOOKBACK; i < closes.length - 1; i++) {
    if (closes[i] > hi) hi = closes[i];
    if (closes[i] < lo) lo = closes[i];
  }
  return { hi, lo };
}

await runBars({
  onBatch(state: BarsState): OrderInput[] {
    const close = state.close(SYMBOL);
    if (close === null) return [];
    closes.push(close);

    const pos = state.positions.get(SYMBOL);
    if (pos) {
      if (peak === null || close > peak) peak = close;
      const { lo } = priorRange();
      // Integer comparison only: close <= peak * 0.99, no floating point.
      const stopped = close * 10_000n <= peak * (10_000n - TRAIL_BPS);
      if (stopped || close < lo) {
        peak = null;
        return [{ side: 'sell', symbol: SYMBOL, qty: pos.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    if (closes.length <= LOOKBACK) return [];
    const { hi } = priorRange();
    if (close > hi) {
      peak = close;
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: state.cash, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});
