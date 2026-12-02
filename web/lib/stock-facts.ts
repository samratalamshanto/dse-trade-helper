// Per-stock facts from stored DSE data and DSE's DSEX history. Facts only, never advice.
import { isEmptyDeclaration, toIso } from './announcements.ts';
import { dhakaToday } from './dhaka.ts';
import type { IndexPoint } from './index-history.ts';
import { adjust, traded, type Adj } from './price-history.ts';
import type { Declaration, Dividend, SeriesPoint, SharePattern } from './types.ts';

export const SIX_MONTH_CAL_DAYS = 183;
// A base close older than this (a share that seldom trades) is not a 6-month figure.
const SIX_MONTH_MAX_BASE_DAYS = 213;
export const MIN_TRADED_DAYS = 120;
export const SWING_DAYS = 60;
export const AVERAGE_DAYS = 200;
export const SPONSOR_FALL_PTS = 2;
const RECENT_DAYS = 365;
const DAY_MS = 86_400_000;
const DEFAULT_FACE_VALUE = 10;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const round = (x: number, d = 1): number => Math.round(x * 10 ** d) / 10 ** d + 0;
const daysBefore = (iso: string, n: number): string => new Date(Date.parse(iso + 'T00:00:00Z') - n * DAY_MS).toISOString().slice(0, 10);

// Traded days only, back-adjusted for cash and bonus dividends, so an ex-date is not a price move.
export function adjustedCloses(series: readonly SeriesPoint[], declarations: readonly Declaration[] = [], faceValue?: number | null): Adj[] {
  const s = series.filter((p) => Number.isFinite(p.price) && p.price > 0 && traded(p));
  return adjust(s, declarations, faceValue || DEFAULT_FACE_VALUE).adj;
}

// % change from the last adjusted close on or before 183 days back (from) to priceNow (else the last close); null on short history.
export function sixMonthChange(adj: readonly Adj[], priceNow?: number | null): { pct: number; from: string; to: string } | null {
  if (adj.length < MIN_TRADED_DAYS) return null;
  const to = adj.at(-1)!.date;
  const base = adj.findLast((p) => p.date <= daysBefore(to, SIX_MONTH_CAL_DAYS));
  if (!base || base.date < daysBefore(to, SIX_MONTH_MAX_BASE_DAYS)) return null;
  const now = priceNow != null && priceNow > 0 ? priceNow : adj.at(-1)!.p;
  return { pct: round(((now - base.p) / base.p) * 100), from: base.date, to };
}

// DSEX % change between its closes on or before `from` and `to` (default: latest); null when the history does not reach back.
export function indexChange(points: readonly IndexPoint[], from: string | null, to?: string): number | null {
  const base = from ? points.findLast((p) => p.date <= from) : undefined;
  const last = to ? points.findLast((p) => p.date <= to) : points.at(-1);
  return base && last && base !== last ? round(((last.value - base.value) / base.value) * 100) : null;
}

// Latest DSEX close against the mean of its last AVERAGE_DAYS closes; null with fewer points.
export function aboveAverage(points: readonly IndexPoint[]): boolean | null {
  if (points.length < AVERAGE_DAYS) return null;
  const window = points.slice(-AVERAGE_DAYS);
  return points.at(-1)!.value > window.reduce((a, p) => a + p.value, 0) / AVERAGE_DAYS;
}

// Standard deviation of the daily % changes over the last SWING_DAYS traded days; null on short history.
export function dailySwing(adj: readonly Adj[]): number | null {
  const c = adj.slice(-(SWING_DAYS + 1)).map((p) => p.p);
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

type Kind = DividendChange['kind'];
interface Total { year: number; cash: number; stock: number }

const amounts = (d: Declaration) => (d.noDividend ? { cash: 0, stock: 0 } : { cash: d.cashPct ?? 0, stock: d.stockPct ?? 0 });
// Sums of rates like 7.1 + 3.3 must equal 10.4, so totals are compared at 2 decimals.
const r2 = (x: number): number => round(x, 2);

function kindOf(cur: Total, prev: Total): Kind {
  if (cur.cash + cur.stock === 0) return prev.cash + prev.stock > 0 ? 'skip' : 'other';
  if (cur.cash < prev.cash) return cur.stock <= prev.stock ? 'cut' : 'other';
  if (cur.cash > prev.cash && cur.stock >= prev.stock) return 'up';
  return 'other';
}

const yearOf = (d: Declaration): number => Number(d.periodEnd!.slice(0, 4));

// Year totals (interims included) vs the previous year; less cash with no more bonus is a cut; cash to bonus is neither.
export function dividendChange(declarations: readonly Declaration[], dividends: readonly Dividend[], now = new Date()): DividendChange | null {
  const finals = declarations.filter((d) => d.announced && d.periodEnd && !d.interim && !isEmptyDeclaration(d))
    .sort((a, b) => b.announced!.localeCompare(a.announced!));
  const latest = finals[0];
  if (!latest) return null;
  const year = yearOf(latest);
  // DSE's yearly table holds the year total; without it, a final plus the interims announced since the final before it.
  const total = (y: number, final: Declaration | undefined): Total | null => {
    const row = dividends.find((d) => d.year === y);
    if (row) return { year: y, cash: r2(row.cash ?? 0), stock: r2(row.stock ?? 0) };
    if (!final) return null;
    const after = finals.find((d) => yearOf(d) < yearOf(final))?.announced ?? dhakaToday(new Date(Date.parse(final.announced!) - RECENT_DAYS * DAY_MS));
    const extra = declarations.filter((d) => d.interim && !d.noDividend && d.announced && d.announced > after && d.announced < final.announced!).map(amounts);
    const sum = [amounts(final), ...extra].reduce((a, b) => ({ cash: a.cash + b.cash, stock: a.stock + b.stock }), { cash: 0, stock: 0 });
    return { year: y, cash: r2(sum.cash), stock: r2(sum.stock) };
  };
  const older = finals.find((d) => yearOf(d) < year);
  const prev = older ? total(yearOf(older), older) : total(year - 1, undefined);
  const cur = total(year, latest);
  if (!prev || !cur) return null;
  return {
    kind: kindOf(cur, prev), year, cashPct: cur.cash, stockPct: cur.stock, prevYear: prev.year, prevCashPct: prev.cash, prevStockPct: prev.stock,
    announced: latest.announced!, recent: latest.announced! >= dhakaToday(new Date(now.getTime() - RECENT_DAYS * DAY_MS)),
  };
}

export function parts(cash: number, stock: number): string {
  if (cash > 0 && stock > 0) return `${cash}% cash + ${stock}% stock`;
  if (stock > 0) return `${stock}% stock, no cash`;
  if (cash > 0) return `${cash}% cash`;
  return 'no dividend';
}

// One English sentence for the page (translated by its template) and for Telegram.
export function dividendSentence(d: DividendChange): string {
  if (d.cashPct + d.stockPct === 0) return `No dividend declared for ${d.year}; ${parts(d.prevCashPct, d.prevStockPct)} for ${d.prevYear}.`;
  if (d.kind === 'cut' && d.stockPct === 0 && d.prevStockPct === 0) return `Declared ${d.cashPct}% cash for ${d.year}, down from ${d.prevCashPct}% for ${d.prevYear}.`;
  return `Declared ${parts(d.cashPct, d.stockPct)} for ${d.year}; ${parts(d.prevCashPct, d.prevStockPct)} for ${d.prevYear}.`;
}

export interface OwnerTrend {
  sponsorFrom: number | null; sponsorTo: number | null; foreignFrom: number | null; foreignTo: number | null;
  institutionFrom: number | null; institutionTo: number | null;
  // "Jun 2025"; from is null when only one report falls in the 12 months up to the latest one.
  from: string | null; to: string | null;
  sponsorFall: number | null;
  current: boolean;
}

const monthYear = (s: string | null | undefined): string | null => {
  const iso = toIso(s);
  return iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : null;
};
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

// The latest shareholding report against the earliest one in the 12 months before it (DSE lists them oldest first).
export function ownerTrend(pattern: readonly SharePattern[], now = new Date()): OwnerTrend | null {
  const last = pattern.at(-1);
  if (!last || (num(last.sponsor) == null && num(last.foreign) == null)) return null;
  const lastIso = toIso(last.date);
  const since = lastIso ? daysBefore(lastIso, RECENT_DAYS) : null;
  const first = since ? pattern.slice(0, -1).find((p) => (toIso(p.date) ?? '') >= since) ?? null : null;
  const fall = first && num(first.sponsor) != null && num(last.sponsor) != null ? round(num(first.sponsor)! - num(last.sponsor)!) : null;
  return {
    sponsorFrom: first ? num(first.sponsor) : null, sponsorTo: num(last.sponsor), foreignFrom: first ? num(first.foreign) : null, foreignTo: num(last.foreign),
    institutionFrom: first ? num(first.institution) : null, institutionTo: num(last.institution),
    from: first ? monthYear(first.date) : null, to: monthYear(last.date), sponsorFall: fall,
    current: !!lastIso && lastIso >= dhakaToday(new Date(now.getTime() - RECENT_DAYS * DAY_MS)),
  };
}

export interface StockFacts {
  // Stored traded days, so the page can say how short the history is.
  historyDays: number;
  change6m: number | null; change6mRank: number | null;
  dsex6m: number | null; dsexAboveAverage: boolean | null;
  swing: number | null; swingRank: number | null;
  dividend: DividendChange | null;
  owners: OwnerTrend | null;
}

interface FactsInput {
  code: string; price?: number | null; faceValue?: number | null; series?: SeriesPoint[]; dividends?: Dividend[]; sharePattern?: SharePattern[];
  events?: { declarations?: Declaration[] } | null;
}

// Facts for every company, ranked within the given list (the DSE equities).
export function stockFacts(companies: readonly FactsInput[], now = new Date(), dsex: readonly IndexPoint[] = []): Record<string, StockFacts> {
  const base = companies.map((c) => {
    const adj = adjustedCloses(c.series ?? [], c.events?.declarations ?? [], c.faceValue);
    return { code: c.code, days: adj.length, six: sixMonthChange(adj, c.price), swing: dailySwing(adj), c };
  });
  const changes = base.map((b) => b.six?.pct ?? null), swings = base.map((b) => b.swing);
  const dsexAboveAverage = aboveAverage(dsex);
  return Object.fromEntries(base.map(({ code, days, six, swing, c }) => [code, {
    historyDays: days,
    change6m: six?.pct ?? null, change6mRank: rankPct(six?.pct ?? null, changes),
    dsex6m: indexChange(dsex, six?.from ?? null, six?.to), dsexAboveAverage, swing, swingRank: rankPct(swing, swings, false),
    dividend: dividendChange(c.events?.declarations ?? [], c.dividends ?? [], now), owners: ownerTrend(c.sharePattern ?? [], now),
  }]));
}
