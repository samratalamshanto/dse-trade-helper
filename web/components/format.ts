import type { MarketSession } from '@/lib/dse';
import { toIso } from '../lib/announcements.ts';

export const fmt = (n: number | null | undefined, d = 2): string =>
  n == null || !Number.isFinite(n) ? '—' : Number(n).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

export const signed = (n: number | null | undefined, d = 1): string => (n == null ? '—' : `${n > 0 ? '+' : ''}${fmt(n, d)}%`);

export const tone = (n: number | null | undefined): string => (n == null || n === 0 ? '' : n > 0 ? 'up' : 'down');

export const pctNum = (v: number | null | undefined): string => (v == null ? '—' : Number.isInteger(v) ? String(v) : fmt(v, 2));

// "10%", "10% bonus" or both; a missing cash part is left out, never shown as "—%".
export const dividendParts = (cashPct: number | null | undefined, stockPct: number | null | undefined): string[] =>
  [cashPct != null ? `${pctNum(cashPct)}%` : null, stockPct ? `${pctNum(stockPct)}% bonus` : null].filter((x): x is string => x != null);

// The best value of a /compare row; a "higher is better" row marks none when the highest is zero or below.
export function bestKey(vals: readonly (readonly [string, number])[], better: 'low' | 'high'): string | null {
  if (vals.length < 2) return null;
  const best = vals.reduce((a, b) => ((better === 'low' ? b[1] < a[1] : b[1] > a[1]) ? b : a));
  return better === 'high' && best[1] <= 0 ? null : best[0];
}

// "Wed 5 Nov", with the year when it is not this year ("Wed 5 Nov 2025").
export function sessionDayLabel(iso: string | null | undefined, lang: string, todayIso: string): string | null {
  if (!iso) return null;
  const sameYear = iso.slice(0, 4) === todayIso.slice(0, 4);
  return new Date(iso + 'T00:00:00Z').toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB',
    { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' }).replace(',', '');
}

export const fmtDate = (iso: string | null | undefined): string =>
  iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';

export const fmtDateLang = (iso: string | null | undefined, lang: string): string => {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00Z');
  if (lang === 'bn') return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

export const monthName = (ym: string | null | undefined): string =>
  ym ? new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '—';

export const monthYearShort = (ym: string | null | undefined): string => {
  if (!ym) return '';
  const d = new Date(ym + '-01T00:00:00Z');
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
};

export { dhakaToday } from '../lib/dhaka.ts';

// DSE's "Nov 23, 2026 at 2:42 PM" as "2:42 PM" on that day, else "Mon 23 Nov, 2:42 PM", so an old time never reads as today's.
export function lastDataLabel(dataTime: string | null | undefined, sessionDate: string | null | undefined, today: string, lang: string): string {
  const iso = toIso(dataTime) ?? sessionDate;
  const time = /\d{1,2}:\d{2}\s*[AP]M/i.exec(dataTime ?? '')?.[0] ?? '';
  if (!iso) return time;
  if (iso === today && time) return time;
  const day = new Date(iso + 'T00:00:00Z').toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  return time ? `${day}, ${time}` : day;
}

// One unit everywhere: crore taka (৳1 cr = ৳100 lakh).
export function moneyPerDay(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  if (v < 1e5) return 'under ৳0.01 cr';
  return '৳' + fmt(v / 1e7, v >= 1e7 ? 1 : 2) + ' cr';
}

const SECTOR_NAMES: Record<string, string> = {
  'Financial In': 'Financial institutions', TravelLeisur: 'Travel & leisure', ServRealEst: 'Services & real estate', PharmaChem: 'Pharma & chemicals',
  FoodAllied: 'Food & allied', FuelPower: 'Fuel & power', PaperPrint: 'Paper & printing', Misc: 'Miscellaneous', MutFund: 'Mutual funds',
};
export const sectorName = (s: string): string => SECTOR_NAMES[s] || s;

export type MarketStateKey = 'open' | 'preopen' | 'closed' | 'unknown';

// One place decides the market state, so the header and the dashboard never disagree.
export function marketState(s: MarketSession | null | undefined): { key: MarketStateKey; short: string; long: string } {
  if (!s) return { key: 'unknown', short: 'Unknown', long: '' };
  const dhakaNow = new Date(Date.now() + 6 * 3_600_000).toISOString().slice(11, 16);
  if (s.isOpen) return { key: 'open', short: '● Open', long: 'Market open · updates every minute' };
  if (s.tradingDay && s.opening && dhakaNow < s.opening) return { key: 'preopen', short: 'Pre-open', long: `Pre-open · market opens ${s.opening} today` };
  return { key: 'closed', short: 'Closed', long: `Market closed${s.next ? ` · next session ${fmtDate(s.next)}` : ''}` };
}

const OPEN_GRACE_MIN = 15;
const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export const SLOW_REFRESH_MS = 5 * 60_000;

export function shouldAutoRefresh(s: MarketSession | null | undefined): boolean {
  if (marketState(s).key === 'open') return true;
  if (!s?.tradingDay || !s.opening) return false;
  const dhakaNow = new Date(Date.now() + 6 * 3_600_000).toISOString().slice(11, 16);
  return Math.abs(minutes(dhakaNow) - minutes(s.opening)) <= OPEN_GRACE_MIN;
}

export function refreshDue(s: MarketSession | null | undefined, lastRefresh: number, now = Date.now()): boolean {
  return shouldAutoRefresh(s) || now - lastRefresh >= SLOW_REFRESH_MS;
}

// Empty values (no P/E, no yield) always sort to the end, whichever direction is chosen.
export function compareNullsLast(x: unknown, y: unknown, dir: number): number {
  const empty = (v: unknown) => v == null || (typeof v === 'number' && !Number.isFinite(v));
  if (empty(x) || empty(y)) return empty(x) === empty(y) ? 0 : empty(x) ? 1 : -1;
  return ((x as number) > (y as number) ? 1 : (x as number) < (y as number) ? -1 : 0) * dir;
}

// Market reference points for a score: median and 75th percentile (linear interpolation), rounded; null when no scores.
export function scoreRefs(scores: readonly (number | null | undefined)[]): { median: number; top25: number } | null {
  const s = scores.filter((x): x is number => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const q = (p: number) => { const i = (s.length - 1) * p, lo = Math.floor(i); return Math.round(s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo)); };
  return { median: q(0.5), top25: q(0.75) };
}

// "GP[A]"; a missing category gives the code alone, never "GP[undefined]".
export const codeWithCategory = (code: string, category: string | null | undefined): string => (category ? `${code}[${category}]` : code);

// The DSE board (PUBLIC, SME, ATB, ...) as a label; a missing board gives none.
export const boardLabel = (board: string | null | undefined): string => board?.trim() || '';
