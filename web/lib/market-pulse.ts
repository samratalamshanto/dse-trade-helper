import fs from 'node:fs';
import path from 'node:path';
import { toIso } from './announcements.ts';
import { cached, fetchDse, livePrices, marketSession, snapshot, type Snapshot, type SnapshotRow } from './dse.ts';
import { dhakaToday } from './dhaka.ts';
import { ownDir, SHARED_DIR } from './store.ts';

// Home-page market cards: today's breadth and turnover share, DSE and BSEC notices, and the hand-edited rates strip.
const HISTORY_FILE = 'market-days.json';
const HISTORY_KEEP = 60;
const TOP_N = 10;
export const AVG_DAYS = 30;
export const AVG_MIN_DAYS = 20;
const DSEX_AVG_DAYS = 200;
const NOTICES_SHOWN = 5;
const NEWS_TTL_MS = 10 * 60_000;
const HOUR_MS = 60 * 60_000;
const BSEC_TIMEOUT_MS = 5_000;
// A copy up to this old answers at once while it reloads; an older one is not shown and the card says BSEC failed.
const BSEC_STALE_MS = 6 * HOUR_MS;
const BSEC_MAX_BYTES = 2 * 1024 * 1024;
const USD_MAX_AGE_DAYS = 45;
const INFLATION_MAX_AGE_MONTHS = 3;
const DAY_MS = 86_400_000;
const MARKET_CODES: Record<string, string> = { EXCH: 'DSE', REGL: 'BSEC' };
export const DSE_NEWS_URL = 'https://www.dse.com.bd/news';
const BSEC_URL = 'https://sec.gov.bd/press-release';

export interface MarketDay { date: string; advanced: number; declined: number; unchanged: number; top10Share: number | null }

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const count = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0;
// A real calendar day, so 2026-02-30 is refused.
const realDate = (x: unknown): x is string => typeof x === 'string' && ISO_RE.test(x) && new Date(x + 'T00:00:00Z').toISOString().slice(0, 10) === x;

// Pre-open (about 08:30-10:00 Dhaka) DSE resets the price list: every ltp is 0.
export const isPreOpen = (rows: SnapshotRow[]): boolean => !rows.some((r) => r.ltp > 0);

// Share of the day's traded value (price-list rows) taken by the TOP_N biggest rows, in percent.
export function top10Share(rows: SnapshotRow[]): number | null {
  const values = rows.map((r) => r.value).filter((v) => isNum(v) && v > 0).sort((a, b) => b - a);
  const total = values.reduce((a, b) => a + b, 0);
  return total > 0 ? (values.slice(0, TOP_N).reduce((a, b) => a + b, 0) / total) * 100 : null;
}

// Live figures when trading has happened; before the open the last stored day, else DSE's own last daily total.
export function todayFigures(snap: Snapshot, rows: SnapshotRow[], history: MarketDay[], sessionDate: string | null): MarketDay & { live: boolean } | null {
  if (!isPreOpen(rows)) {
    const b = snap.market.breadth;
    return { date: sessionDate || dhakaToday(), advanced: b.advanced, declined: b.declined, unchanged: b.unchanged, top10Share: top10Share(rows), live: true };
  }
  const stored = history.at(-1);
  const daily = snap.market.dailyTotals?.at(-1);
  if (stored && (!daily || stored.date >= daily.date)) return { ...stored, live: false };
  return daily ? { date: daily.date, advanced: daily.advanced, declined: daily.declined, unchanged: daily.unchanged, top10Share: null, live: false } : null;
}

// Average share over the last AVG_DAYS stored sessions up to `date`; null until AVG_MIN_DAYS exist.
export function shareAverage(history: MarketDay[], date: string): { avg: number | null; days: number } {
  const xs = history.filter((d) => d.date <= date && isNum(d.top10Share)).slice(-AVG_DAYS).map((d) => d.top10Share as number);
  return { avg: xs.length >= AVG_MIN_DAYS ? xs.reduce((a, b) => a + b, 0) / xs.length : null, days: xs.length };
}

export interface IndexPoint { date: string | null; value: number }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// DSE index-history labels look like "1 Dec '26".
export function pointDate(t: unknown): string | null {
  const m = /^(\d{1,2}) ([A-Z][a-z]{2}) '(\d{2})$/.exec(String(t));
  const mo = m ? MONTHS.indexOf(m[2]) : -1;
  if (!m || mo < 0) return null;
  const iso = `20${m[3]}-${String(mo + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return realDate(iso) ? iso : null;
}

// The shown day's value against the average of the DSEX_AVG_DAYS sessions before it (the shown day is left out).
export function dsexVsAverage(points: IndexPoint[], now: number | null, date: string): { value: number; avg: number; above: boolean } | null {
  const last = points.at(-1);
  const past = points.filter((p) => !p.date || p.date < date);
  if (!last || past.length < DSEX_AVG_DAYS) return null;
  const avg = past.slice(-DSEX_AVG_DAYS).reduce((a, p) => a + p.value, 0) / DSEX_AVG_DAYS;
  const value = isNum(now) && now > 0 ? now : last.value;
  return { value, avg, above: value > avg };
}

export function validDay(x: unknown): MarketDay | null {
  const d = x as MarketDay;
  if (!d || !realDate(d.date) || ![d.advanced, d.declined, d.unchanged].every(count)) return null;
  if (d.top10Share !== null && !(isNum(d.top10Share) && d.top10Share >= 0 && d.top10Share <= 100)) return null;
  return { date: d.date, advanced: d.advanced, declined: d.declined, unchanged: d.unchanged, top10Share: d.top10Share };
}

// Written to this process's own folder (store.ownDir); read from it and the committed data/ copy, newest file winning per date.
const historyPath = (dir: string) => path.join(process.cwd(), dir, HISTORY_FILE);

// broken: files that exist but cannot be read, so a save never replaces them with a shorter history.
function loadHistory(): { days: MarketDay[]; broken: string[] } {
  const byDate = new Map<string, MarketDay>();
  const broken: string[] = [];
  for (const dir of [...new Set([SHARED_DIR, ownDir()])]) {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(historyPath(dir), 'utf8'));
      if (!Array.isArray(raw)) throw new Error('not a list');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue;
      console.warn(`market history ${dir}/${HISTORY_FILE} unreadable`, e);
      broken.push(`${dir}/${HISTORY_FILE}`);
      continue;
    }
    for (const x of raw) { const d = validDay(x); if (d) byDate.set(d.date, d); }
  }
  return { days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)), broken };
}

export const readHistory = (): MarketDay[] => loadHistory().days;

// Adds or replaces the day's entry (one per date) and keeps the newest HISTORY_KEEP days.
export function saveMarketDay(day: MarketDay): { date: string; saved: boolean; reason?: string } {
  const { days, broken } = loadHistory();
  if (broken.length) return { date: day.date, saved: false, reason: `not saved: ${broken.join(', ')} cannot be read; fix it by hand first` };
  const next = [...days.filter((d) => d.date !== day.date), day].sort((a, b) => a.date.localeCompare(b.date)).slice(-HISTORY_KEEP);
  const file = historyPath(ownDir());
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(next) + '\n');
  fs.renameSync(file + '.tmp', file);
  return { date: day.date, saved: true };
}

// Run after the close (scripts/refresh-data.ts): stores the finished session's breadth and top-10 share, once per date.
export async function recordMarketDay(): Promise<{ date: string; saved: boolean; reason?: string }> {
  const [snap, rows, session] = await Promise.all([snapshot(), livePrices().then(Object.values), marketSession()]);
  const date = session.sessionDate || '';
  if (session.isOpen) return { date, saved: false, reason: 'market open' };
  if (isPreOpen(rows) || !ISO_RE.test(date)) return { date, saved: false, reason: 'no finished session in the snapshot' };
  const fig = todayFigures(snap, rows, [], date);
  const day = validDay({ ...fig, date, top10Share: fig?.top10Share == null ? null : Math.round(fig.top10Share * 100) / 100 });
  return day ? saveMarketDay(day) : { date, saved: false, reason: 'figures not valid' };
}

// ---- Notices ----

export interface Notice { source: 'DSE' | 'BSEC'; via: 'dse-news' | 'bsec-press'; title: string; date: string; url: string }
interface NewsRow { code?: string; date?: string; time?: string; summary?: string }

// Market-wide rows of the DSE news feed: EXCH ("DSE NEWS: …") and REGL ("BSEC NEWS: …"). Titles are kept exactly.
export function feedNotices(rows: NewsRow[]): Notice[] {
  return rows.flatMap((r) => {
    const source = MARKET_CODES[r.code ?? ''] as Notice['source'] | undefined;
    const title = (r.summary ?? '').trim();
    const date = toIso(r.date);
    return source && title && date ? [{ source, via: 'dse-news' as const, title, date, url: DSE_NEWS_URL }] : [];
  });
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…',
};
// Named and numeric HTML entities; an unknown name or an invalid code point stays as written.
export function decodeEntities(s: string): string {
  return s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, k: string) => {
    if (k[0] !== '#') return Object.hasOwn(NAMED, k.toLowerCase()) ? NAMED[k.toLowerCase()] : whole;
    const n = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : whole;
  });
}
const text = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
const bsecLink = (href: string): string | null => {
  try {
    const u = new URL(decodeEntities(href));
    return u.protocol === 'https:' && u.hostname === 'sec.gov.bd' ? u.href : null;
  } catch { return null; }
};

// BSEC press-release table rows: <td>December 01, 2026</td><td><a href="https://sec.gov.bd/storage/…pdf">title</a></td>.
export function parseBsecPress(html: string): Notice[] {
  const out: Notice[] = [];
  for (const [, row] of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    const link = cells[1]?.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const url = link ? bsecLink(link[1]) : null;
    const date = toIso(text(cells[0] ?? ''));
    const title = link ? text(link[2]) : '';
    if (date && url && title) out.push({ source: 'BSEC', via: 'bsec-press', title, date, url });
  }
  return out;
}

// A title seen on several days is one notice with its first date; then newest first.
export function newestNotices(items: Notice[], n = NOTICES_SHOWN): Notice[] {
  const first = new Map<string, Notice>();
  for (const x of items) {
    const key = x.via + ' ' + x.title.toLowerCase();
    const seen = first.get(key);
    if (!seen || x.date < seen.date) first.set(key, x);
  }
  return [...first.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, n);
}

const dseNews = () => cached('news', NEWS_TTL_MS, async () => {
  const body = await (await fetchDse('/api/live/news')).json() as { rows?: NewsRow[] };
  if (!Array.isArray(body?.rows)) throw new Error('DSE news feed has no rows');
  return feedNotices(body.rows);
});

// Reads the body as it streams and stops at max bytes, so a huge page never sits in memory whole.
async function cappedText(res: Response, max: number): Promise<string> {
  if (Number(res.headers.get('content-length')) > max) throw new Error(`BSEC press-release page is larger than ${max} bytes`);
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error(`BSEC press-release page is larger than ${max} bytes`);
    }
    chunks.push(r.value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

let bsecLoadedAt = 0;
const loadBsec = async (): Promise<Notice[]> => {
  const res = await fetch(BSEC_URL, { headers: { 'User-Agent': 'Mozilla/5.0 dse-helper' }, signal: AbortSignal.timeout(BSEC_TIMEOUT_MS), cache: 'no-store' });
  if (!res.ok) throw new Error(`BSEC press releases returned HTTP ${res.status}`);
  const items = parseBsecPress(await cappedText(res, BSEC_MAX_BYTES));
  if (!items.length) throw new Error('BSEC press-release page has no rows the parser can read; the layout may have changed');
  bsecLoadedAt = Date.now();
  return items;
};

// cached() keeps serving the last good copy after a failure; past BSEC_STALE_MS that copy counts as a failure.
async function bsecPress(): Promise<Notice[]> {
  const items = await cached('bsec-press', HOUR_MS, loadBsec, BSEC_STALE_MS);
  if (Date.now() - bsecLoadedAt > BSEC_STALE_MS) throw new Error('BSEC press releases have not loaded for 6 hours');
  return items;
}

async function notices(): Promise<{ items: Notice[]; failed: string[] }> {
  const failed: string[] = [];
  const settle = (label: string, p: Promise<Notice[]>) => p.catch((e: unknown) => { failed.push(label); console.warn(`notices: ${label} not loaded`, e); return []; });
  const [dse, bsec] = await Promise.all([settle('DSE', dseNews()), settle('BSEC', bsecPress())]);
  return { items: newestNotices([...dse, ...bsec]), failed };
}

// ---- Rates and calendar (hand-edited data/macro.json) ----

interface Sourced { source: string; url: string }
export interface Macro {
  checkedBy: string | null; checkedOn: string | null;
  policyRate: Sourced & { value: number; previous: number; changed: string };
  usdBdt: Sourced & { value: number; date: string };
  inflation: Sourced & { value: number; month: string };
  events: { label: string; month: string }[];
}

const str = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '';
const sourced = (x: Record<string, unknown>) => str(x.source) && str(x.url) && /^https:\/\//.test(x.url);
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : null);

// Returns the reason the file is wrong, or the checked value. The owner edits it by hand, so every field is checked.
export function validMacro(raw: unknown, today = dhakaToday()): { macro: Macro } | { error: string } {
  const m = obj(raw);
  if (!m) return { error: 'not an object' };
  const p = obj(m.policyRate), u = obj(m.usdBdt), i = obj(m.inflation);
  const positive = (x: unknown) => isNum(x) && x > 0;
  if (!p || !positive(p.value) || !positive(p.previous) || !realDate(p.changed) || p.changed > today || !sourced(p)) return { error: 'policyRate needs value and previous above 0, changed (a real YYYY-MM-DD, not in the future), source, url' };
  if (!u || !positive(u.value) || !realDate(u.date) || u.date > today || !sourced(u)) return { error: 'usdBdt needs value above 0, date (a real YYYY-MM-DD, not in the future), source, url' };
  if (!i || !positive(i.value) || !str(i.month) || !MONTH_RE.test(i.month) || i.month > today.slice(0, 7) || !sourced(i)) return { error: 'inflation needs value above 0, month (YYYY-MM, not in the future), source, url' };
  if (!Array.isArray(m.events) || !m.events.every((e) => str(obj(e)?.label) && MONTH_RE.test(String(obj(e)?.month)))) return { error: 'events needs a list of { label, month (YYYY-MM) }' };
  if (!(m.checkedBy === null || str(m.checkedBy)) || !(m.checkedOn === null || realDate(m.checkedOn))) return { error: 'checkedBy and checkedOn must be text (YYYY-MM-DD for the date) or null' };
  const pick = (x: Record<string, unknown>, keys: string[]): unknown => Object.fromEntries(keys.map((k) => [k, x[k]]));
  return { macro: {
    checkedBy: m.checkedBy as string | null, checkedOn: m.checkedOn as string | null,
    policyRate: pick(p, ['value', 'previous', 'changed', 'source', 'url']) as Macro['policyRate'],
    usdBdt: pick(u, ['value', 'date', 'source', 'url']) as Macro['usdBdt'],
    inflation: pick(i, ['value', 'month', 'source', 'url']) as Macro['inflation'],
    events: (m.events as { label: string; month: string }[]).map((e) => ({ label: e.label, month: e.month })),
  } };
}

export function readMacro(): Macro | null {
  let raw: unknown;
  // A literal 'data' folder, so the build traces only that folder.
  try { raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data', 'macro.json'), 'utf8')); } catch (e) {
    console.warn('rates strip hidden: data/macro.json missing or not JSON', e);
    return null;
  }
  const r = validMacro(raw);
  if ('error' in r) { console.warn('rates strip hidden: data/macro.json is not valid', new Error(r.error)); return null; }
  return r.macro;
}

export type ShownMacro = Omit<Macro, 'usdBdt' | 'inflation' | 'checkedBy' | 'checkedOn'> & { usdBdt: Macro['usdBdt'] | null; inflation: Macro['inflation'] | null };

const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

// The strip shows only after the owner has checked the file, and never a value past its age limit.
export function shownMacro(m: Macro | null, today = dhakaToday()): ShownMacro | null {
  if (!m?.checkedBy) return null;
  const usdOld = (Date.parse(today) - Date.parse(m.usdBdt.date)) / DAY_MS > USD_MAX_AGE_DAYS;
  const inflationOld = monthsBetween(m.inflation.month, today.slice(0, 7)) > INFLATION_MAX_AGE_MONTHS;
  return { policyRate: m.policyRate, usdBdt: usdOld ? null : m.usdBdt, inflation: inflationOld ? null : m.inflation, events: m.events };
}

// ---- The API answer ----

const dsexHistory = () => cached('dsex-1y', HOUR_MS, async () => {
  const body = await (await fetchDse('/api/live/index-history?code=DSEX&range=1y')).json() as { points?: { t?: unknown; value?: unknown }[] };
  const points = (body?.points ?? []).flatMap((p) => (isNum(p.value) ? [{ date: pointDate(p.t), value: p.value }] : []));
  if (!points.length) throw new Error('DSEX history has no points');
  return points;
});

// Each part fails on its own: a broken source hides its line, never the whole answer.
export async function marketPulse() {
  const session = await marketSession().catch((e: unknown) => { console.warn('market session not available', e); return null; });
  const today = await (async () => {
    const [snap, rows] = await Promise.all([snapshot(), livePrices().then(Object.values)]);
    const history = readHistory();
    const fig = todayFigures(snap, rows, history, session?.sessionDate ?? null);
    if (!fig) return null;
    const dsexNow = fig.live ? snap.market.indices.find((x) => x.key === 'DSEX')?.value ?? null : null;
    const dsex = await dsexHistory().then((v) => dsexVsAverage(v, dsexNow, fig.date), (e: unknown) => { console.warn('DSEX 200-day average not available', e); return null; });
    return { ...fig, average: shareAverage(history, fig.date), averageDays: AVG_DAYS, averageNeeds: AVG_MIN_DAYS, dsex };
  })().catch((e: unknown) => { console.warn('market card figures not available', e); return null; });
  return { today, notices: await notices(), macro: shownMacro(readMacro()), session, updatedAt: Date.now() };
}

export type MarketPulse = Awaited<ReturnType<typeof marketPulse>>;
