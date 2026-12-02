import { breakEvenPrice } from './positions.ts';
import { holdingsFrom, type Trade } from './trades.ts';

const money = (x: number) => Math.round(x * 100) / 100;

// Cost a share of each held code, buy commission included; a buy saved without one gets pct % of its value.
export function costsWithBuyFee(trades: readonly Trade[], pct: number): Map<string, number> {
  const filled = trades.map((t) => (t.side === 'BUY' && t.commission == null ? { ...t, commission: (t.quantity * t.price * pct) / 100 } : t));
  return new Map(holdingsFrom(filled).holdings.filter((h) => h.shares > 0).map((h) => [h.code, h.avgCost]));
}

export interface SellNow { code: string; shares: number; cost: number; price: number | null; breakEven: number; gapPct: number | null; reached: boolean; cash: number | null; fee: number | null; pl: number | null }

// Figures for selling every share at the price now, after the sell commission.
export function sellNow(h: { code: string; shares: number; price: number | null }, cost: number, pct: number): SellNow {
  const breakEven = breakEvenPrice(cost, pct);
  const base = { code: h.code, shares: h.shares, cost, price: h.price, breakEven };
  if (h.price == null || !(h.price > 0)) return { ...base, price: null, gapPct: null, reached: false, cash: null, fee: null, pl: null };
  const gross = h.shares * h.price;
  const fee = money((gross * pct) / 100);
  const cash = money(gross - fee);
  return { ...base, gapPct: ((breakEven - h.price) / h.price) * 100, reached: h.price >= breakEven, cash, fee, pl: money(cash - h.shares * cost) };
}

export function sellTotals(rows: readonly SellNow[]): { cash: number; fee: number; pl: number; noPrice: number } {
  const priced = rows.filter((r) => r.cash != null);
  return {
    cash: money(priced.reduce((a, r) => a + r.cash!, 0)),
    fee: money(priced.reduce((a, r) => a + r.fee!, 0)),
    pl: money(priced.reduce((a, r) => a + r.pl!, 0)),
    noPrice: rows.length - priced.length,
  };
}
