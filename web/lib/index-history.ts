// DSEX daily closes for the last year from DSE (points like { t: "1 Dec '25", value: 4914.7 }), with ISO dates.
import { cached, fetchDse, UpstreamError } from './dse.ts';

const HOUR_MS = 60 * 60_000;
// The last good history answers at once while the hourly refresh runs.
const STALE_MAX_MS = 24 * HOUR_MS;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export interface IndexPoint { date: string; value: number }

// "1 Dec '25" -> "2025-12-01"; null for anything else.
export function pointDate(t: unknown): string | null {
  const m = /^(\d{1,2}) ([A-Za-z]{3}) '(\d{2})$/.exec(String(t).trim());
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  if (!m || month < 0) return null;
  const d = new Date(Date.UTC(2000 + Number(m[3]), month, Number(m[1])));
  return d.getUTCDate() === Number(m[1]) ? d.toISOString().slice(0, 10) : null;
}

// Dated, finite, positive points, oldest first; a point without a readable date is dropped.
export function parseIndexPoints(body: unknown): IndexPoint[] {
  const points = (body as { points?: unknown })?.points;
  if (!Array.isArray(points)) return [];
  return points.flatMap((p: { t?: unknown; value?: unknown }) => {
    const date = pointDate(p?.t);
    return date && typeof p.value === 'number' && Number.isFinite(p.value) && p.value > 0 ? [{ date, value: p.value }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

export const dsexHistory = (): Promise<IndexPoint[]> => cached('dsex-history-1y', HOUR_MS, async () => {
  const res = await fetchDse('/api/live/index-history?code=DSEX&range=1y');
  let body: unknown;
  try { body = await res.json(); } catch (e) { throw new UpstreamError('DSE index history sent unreadable JSON', { cause: e }); }
  const points = parseIndexPoints(body);
  if (!points.length) throw new UpstreamError('DSE index history has no dated points');
  return points;
}, STALE_MAX_MS);
