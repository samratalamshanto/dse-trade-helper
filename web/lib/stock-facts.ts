// Per-stock facts from stored DSE data; no DSEX comparison, because DSEX history is not stored.
import { isEmptyDeclaration, toIso } from './announcements.ts';
import { dhakaToday } from './dhaka.ts';
import type { Declaration, Dividend, SeriesPoint, SharePattern } from './types.ts';

export const SIX_MONTH_DAYS = 126;
export const SWING_DAYS = 60;
export const SPONSOR_FALL_PTS = 2;
const RECENT_DAYS = 365;
const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const round = (x: number, d = 1): number => Math.round(x * 10 ** d) / 10 ** d + 0;
const closes = (series: readonly SeriesPoint[]): number[] => series.map((p) => p.price).filter((x) => Number.isFinite(x) && x > 0);

// % change from the close SIX_MONTH_DAYS trading days back to priceNow (else the last close); null on short history.
export function sixMonthChange(series: readonly SeriesPoint[], priceNow?: number | null): number | null {
  const c = closes(series);
  if (c.length <= SIX_MONTH_DAYS) return null;
  const now = priceNow != null && priceNow > 0 ? priceNow : c.at(-1)!;
  return round(((now - c[c.length - 1 - SIX_MONTH_DAYS]) / c[c.length - 1 - SIX_MONTH_DAYS]) * 100);
}

// Standard deviation of the daily % changes over the last SWING_DAYS trading days; null on short history.
export function dailySwing(series: readonly SeriesPoint[]): number | null {
  const c = closes(series).slice(-(SWING_DAYS + 1));
  if (c.length <= SWING_DAYS) return null;
  const moves = c.slice(1).map((x, i) => ((x - c[i]) / c[i]) * 100);
  const mean = moves.reduce((a, b) => a + b, 0) / moves.length;
  return round(Math.sqrt(moves.reduce((a, b) => a + (b - mean) ** 2, 0) / moves.length), 2);
}

// Share (0-100) of the other values that `value` is above (higher = true) or below; null without a value or others.
export function rankPct(value: number | null, all: readonly (number | null)[], higher = true): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const others = all.filter((x): x is number => x != null && Number.isFinite(x));
  if (others.length < 2) return null;
  const beaten = others.filter((x) => (higher ? x < value : x > value)).length;
  return Math.round((beaten / (others.length - 1)) * 100);
}

export interface DividendChange {
  kind: 'cut' | 'skip' | 'up' | 'other';
  year: number; cashPct: number; stockPct: number;
  prevYear: number; prevCashPct: number; prevStockPct: number;
  announced: string;
  // Announced in the last 12 months.
  recent: boolean;
}

const amounts = (d: Declaration) => (d.noDividend ? { cash: 0, stock: 0 } : { cash: d.cashPct ?? 0, stock: d.stockPct ?? 0 });

const yearOf = (d: Declaration): number => Number(d.periodEnd!.slice(0, 4));

// Year totals (interims included) vs the previous year; less cash with no more bonus is a cut; cash to bonus is neither.
export function dividendChange(declarations: readonly Declaration[], dividends: readonly Dividend[], now = new Date()): DividendChange | null {
  const finals = declarations.filter((d) => d.announced && d.periodEnd && !d.interim && !isEmptyDeclaration(d))
    .sort((a, b) => b.announced!.localeCompare(a.announced!));
  const latest = finals[0];
  if (!latest) return null;
  const year = yearOf(latest);
  // DSE's yearly table holds the year total; without it, a final plus the interims announced since the final before it.
  const total = (y: number, final: Declaration | undefined): { year: number; cash: number; stock: number } | null => {
    const row = dividends.find((d) => d.year === y);
    if (row) return { year: y, cash: row.cash ?? 0, stock: row.stock ?? 0 };
    if (!final) return null;
    const after = finals.find((d) => yearOf(d) < yearOf(final))?.announced ?? dhakaToday(new Date(Date.parse(final.announced!) - RECENT_DAYS * DAY_MS));
    const extra = declarations.filter((d) => d.interim && !d.noDividend && d.announced && d.announced > after && d.announced < final.announced!).map(amounts);
    return [amounts(final), ...extra].reduce((a, b) => ({ year: y, cash: a.cash + b.cash, stock: a.stock + b.stock }), { year: y, cash: 0, stock: 0 });
  };
  const older = finals.find((d) => yearOf(d) < year);
  const prev = older ? total(yearOf(older), older) : total(year - 1, undefined);
  const cur = total(year, latest);
  if (!prev || !cur) return null;
  const kind = cur.cash + cur.stock === 0 && prev.cash + prev.stock > 0 ? 'skip' : cur.cash < prev.cash && cur.stock <= prev.stock ? 'cut' : cur.cash < prev.cash ? 'other' : cur.cash > prev.cash ? 'up' : 'other';
  return {
    kind, year, cashPct: cur.cash, stockPct: cur.stock, prevYear: prev.year, prevCashPct: prev.cash, prevStockPct: prev.stock,
    announced: latest.announced!, recent: latest.announced! >= dhakaToday(new Date(now.getTime() - RECENT_DAYS * DAY_MS)),
  };
}

export const parts = (cash: number, stock: number): string =>
  cash > 0 && stock > 0 ? `${cash}% cash + ${stock}% stock` : stock > 0 ? `${stock}% stock, no cash` : cash > 0 ? `${cash}% cash` : 'no dividend';

// One English sentence for the page (translated by its template) and for Telegram.
export function dividendSentence(d: DividendChange): string {
  if (d.cashPct + d.stockPct === 0) return `No dividend declared for ${d.year}; ${parts(d.prevCashPct, d.prevStockPct)} for ${d.prevYear}.`;
  if (d.kind === 'cut' && d.stockPct === 0 && d.prevStockPct === 0) return `Declared ${d.cashPct}% cash for ${d.year}, down from ${d.prevCashPct}% for ${d.prevYear}.`;
  return `Declared ${parts(d.cashPct, d.stockPct)} for ${d.year}; ${parts(d.prevCashPct, d.prevStockPct)} for ${d.prevYear}.`;
}

export interface OwnerTrend {
  sponsorFrom: number | null; sponsorTo: number | null; foreignFrom: number | null; foreignTo: number | null;
  institutionFrom: number | null; institutionTo: number | null;
  // "Jun 2025"; from is null when DSE has only one shareholding report.
  from: string | null; to: string | null;
  // Points the sponsors fell (positive) between the first and last report; null with one report.
  sponsorFall: number | null;
}

const monthYear = (s: string | null | undefined): string | null => {
  const iso = toIso(s);
  return iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : null;
};
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

// First and last shareholding report (DSE lists them oldest first).
export function ownerTrend(pattern: readonly SharePattern[]): OwnerTrend | null {
  const last = pattern.at(-1);
  if (!last || (num(last.sponsor) == null && num(last.foreign) == null)) return null;
  const first = pattern.length > 1 ? pattern[0] : null;
  const fall = first && num(first.sponsor) != null && num(last.sponsor) != null ? round(num(first.sponsor)! - num(last.sponsor)!) : null;
  return {
    sponsorFrom: first ? num(first.sponsor) : null, sponsorTo: num(last.sponsor), foreignFrom: first ? num(first.foreign) : null, foreignTo: num(last.foreign),
    institutionFrom: first ? num(first.institution) : null, institutionTo: num(last.institution),
    from: first ? monthYear(first.date) : null, to: monthYear(last.date), sponsorFall: fall,
  };
}

export interface StockFacts {
  // Stored trading days with a price, so the page can say how short the history is.
  historyDays: number;
  change6m: number | null; change6mRank: number | null;
  swing: number | null; swingRank: number | null;
  dividend: DividendChange | null;
  owners: OwnerTrend | null;
}

interface FactsInput {
  code: string; price?: number | null; series?: SeriesPoint[]; dividends?: Dividend[]; sharePattern?: SharePattern[];
  events?: { declarations?: Declaration[] } | null;
}

// Facts for every company, ranked within the given list (the DSE equities).
export function stockFacts(companies: readonly FactsInput[], now = new Date()): Record<string, StockFacts> {
  const base = companies.map((c) => ({ code: c.code, change6m: sixMonthChange(c.series ?? [], c.price), swing: dailySwing(c.series ?? []), c }));
  const changes = base.map((b) => b.change6m), swings = base.map((b) => b.swing);
  return Object.fromEntries(base.map(({ code, change6m, swing, c }) => [code, {
    historyDays: closes(c.series ?? []).length,
    change6m, change6mRank: rankPct(change6m, changes), swing, swingRank: rankPct(swing, swings, false),
    dividend: dividendChange(c.events?.declarations ?? [], c.dividends ?? [], now), owners: ownerTrend(c.sharePattern ?? []),
  }]));
}
