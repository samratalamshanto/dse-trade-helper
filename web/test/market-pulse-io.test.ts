import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { dhakaToday } from '../lib/dhaka.ts';
import { marketPulse, readHistory, readMacro, saveMarketDay, type MarketDay } from '../lib/market-pulse.ts';

// Each test works in its own empty folder; outside "development" the history file is data/market-days.json (store.ownDir).
Object.assign(process.env, { NODE_ENV: 'test' });
function inTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-pulse-'));
  fs.mkdirSync(path.join(dir, 'data'));
  process.chdir(dir);
  return dir;
}
const day = (date: string, advanced = 1): MarketDay => ({ date, advanced, declined: 2, unchanged: 3, top10Share: 30 });
const historyFile = () => path.join(process.cwd(), 'data', 'market-days.json');
const DAY_MS = 86_400_000;

test('saving a day merges with the stored history, once per date', () => {
  inTempDir();
  fs.writeFileSync(historyFile(), JSON.stringify([day('2026-11-29')]));
  assert.deepEqual(saveMarketDay(day('2026-11-30')), { date: '2026-11-30', saved: true });
  assert.deepEqual(saveMarketDay(day('2026-11-30', 9)), { date: '2026-11-30', saved: true });
  assert.deepEqual(readHistory(), [day('2026-11-29'), day('2026-11-30', 9)], 'the same date is replaced, not added twice');
});

test('a history file that cannot be read is never overwritten', (t) => {
  inTempDir();
  const warn = t.mock.method(console, 'warn', () => {});
  fs.writeFileSync(historyFile(), '[{"date":"2026-11-29"');
  const r = saveMarketDay(day('2026-11-30'));
  assert.equal(r.saved, false);
  assert.match(r.reason ?? '', /cannot be read/);
  assert.equal(fs.readFileSync(historyFile(), 'utf8'), '[{"date":"2026-11-29"', 'file left as it was');
  assert.ok(warn.mock.calls.some((c) => String(c.arguments[0]).includes('unreadable') && c.arguments.at(-1) instanceof Error));
});

test('readMacro returns null and warns with the error for a missing, broken or invalid file', (t) => {
  const dir = inTempDir();
  const warn = t.mock.method(console, 'warn', () => {});
  const file = path.join(dir, 'data', 'macro.json');
  assert.equal(readMacro(), null);
  fs.writeFileSync(file, '{ not json');
  assert.equal(readMacro(), null);
  fs.writeFileSync(file, JSON.stringify({ policyRate: { value: 'high' } }));
  assert.equal(readMacro(), null);
  assert.equal(warn.mock.calls.length, 3);
  assert.ok(warn.mock.calls.every((c) => c.arguments.at(-1) instanceof Error));
});

test('marketPulse: a failing source hides only its own part', async (t) => {
  const dir = inTempDir();
  const warn = t.mock.method(console, 'warn', () => {});
  const today = dhakaToday();
  fs.writeFileSync(path.join(dir, 'data', 'macro.json'), JSON.stringify({
    checkedBy: 'tester', checkedOn: today,
    policyRate: { value: 9.5, previous: 10, changed: today, source: 'Bangladesh Bank', url: 'https://www.bb.org.bd/' },
    usdBdt: { value: 124.75, date: today, source: 'Bangladesh Bank', url: 'https://www.bb.org.bd/' },
    inflation: { value: 8, month: today.slice(0, 7), source: 'BBS', url: 'https://bbs.gov.bd/' },
    events: [],
  }));
  const cols = ['code', 'ltp', 'ycp', 'open', 'high', 'low', 'close', 'volume', 'value', 'trades', 'percent', 'category', 'board', 'sector', 'assetType'];
  const row = (code: string, value: number) => [code, 10, 9, 9, 10, 9, 10, 100, value, 5, 1, 'A', 'PUBLIC', 'Bank', 'EQ'];
  const snapshot = {
    market: { indices: [{ key: 'DSEX', value: 5600, change: 1, percent: 0.1 }], totals: { trades: 10, volume: 100, turnover: 100, marketCap: 1 },
      breadth: { advanced: 3, declined: 2, unchanged: 1 }, dailyTotals: [] },
    prices: { cols, rows: [row('A', 60), row('B', 40)], session: { isOpen: false, sessionDate: today } },
  };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const label = (iso: string) => { const d = new Date(iso + 'T00:00:00Z'); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} '${String(d.getUTCFullYear()).slice(2)}`; };
  // 220 earlier sessions at 5000, then the shown day at 9999, which must stay out of its own average.
  const points = [...Array.from({ length: 220 }, (_, i) => ({ t: label(new Date(Date.parse(today) - (220 - i) * DAY_MS).toISOString().slice(0, 10)), value: 5000 })), { t: label(today), value: 9999 }];
  const bsec = '<table><tr><td>December 01, 2026</td><td><a href="https://sec.gov.bd/a.pdf">Commission meeting</a></td></tr></table>';
  let bsecMode: 'big' | 'ok' | 'fail' = 'big';
  const bigBody = () => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(512 * 1024).fill(32)); } }));
  t.mock.method(globalThis, 'fetch', async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith('/api/live/snapshot')) return Response.json(snapshot);
    if (url.includes('/api/live/index-history')) return Response.json({ points });
    if (url.endsWith('/api/live/news')) return new Response('down', { status: 500 });
    if (url === 'https://sec.gov.bd/press-release') return bsecMode === 'big' ? bigBody() : bsecMode === 'ok' ? new Response(bsec) : new Response('down', { status: 503 });
    throw new Error('unexpected fetch ' + url);
  });
  const start = Date.now();
  let offset = 0;
  t.mock.method(Date, 'now', () => start + offset);
  const at = (ms: number) => { offset = ms; return marketPulse(); };
  const bsecFailed = (r: Awaited<ReturnType<typeof marketPulse>>) => r.notices.failed.includes('BSEC');

  // An endless page is cut off at 2 MB and counts as a failure.
  assert.equal(bsecFailed(await at(0)), true);
  assert.ok(warn.mock.calls.some((c) => String(c.arguments.at(-1)).includes('larger than')));

  bsecMode = 'ok';
  const r = await at(15_000);
  assert.equal(r.today?.advanced, 3);
  assert.equal(r.today?.top10Share, 100);
  assert.deepEqual(r.today?.dsex, { value: 5600, avg: 5000, above: true });
  assert.deepEqual(r.notices.failed, ['DSE']);
  assert.deepEqual(r.notices.items.map((x) => x.title), ['Commission meeting']);
  assert.equal(r.macro?.usdBdt?.value, 124.75);
  assert.ok(warn.mock.calls.some((c) => String(c.arguments[0]).startsWith('notices: DSE not loaded') && c.arguments.at(-1) instanceof Error));

  // BSEC down: a copy younger than 6 hours is still shown; an older one is not.
  bsecMode = 'fail';
  const twoHours = await at(2 * 3_600_000);
  assert.equal(bsecFailed(twoHours), false);
  assert.deepEqual(twoHours.notices.items.map((x) => x.title), ['Commission meeting']);
  const sevenHours = await at(7 * 3_600_000);
  assert.equal(bsecFailed(sevenHours), true);
  assert.deepEqual(sevenHours.notices.items, []);
});
