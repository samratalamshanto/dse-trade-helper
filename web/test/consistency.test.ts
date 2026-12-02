import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { analyze, fourQuestions, metrics, pricePosition, dividendRecord } from '../lib/analysis.ts';
import { priceHistory } from '../lib/price-history.ts';
import { withLive } from '../lib/service.ts';
import { categoryText } from '../lib/glossary.ts';
import { bestKey, dividendParts, sessionDayLabel } from '../components/format.ts';
import type { SnapshotRow } from '../lib/dse.ts';
import type { StoredCompany } from '../lib/store.ts';

// Real rows from data/companies.json (EXIMBANK: last trade 5 Nov 2025, DSE range ৳245.25–৳466.75 against a ৳3.00 price).
const stored = JSON.parse(readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8')) as Record<string, StoredCompany>;
const NOW = new Date('2026-12-02T06:00:00Z');
const live = (code: string, ltp: number): Record<string, SnapshotRow> => ({ [code]: { code, ltp, percent: 1 } as SnapshotRow });

test('EXIMBANK: no trades in 52 weeks gives no 52-week range, no valuation verdict and the same "cannot judge" answer', () => {
  const c = withLive(stored.EXIMBANK, {});
  // ৳3.00 is the last traded close (5 Nov 2025) that DSE carries forward; the DSE range does not belong to it.
  assert.deepStrictEqual([c.price, c.series.filter((p) => p.trades! > 0).at(-1)?.date], [3, '2025-11-05']);
  assert.deepStrictEqual([c.weekLow52, c.weekHigh52], [null, null]);
  const m = metrics(c, NOW);
  assert.deepStrictEqual([m.illiquid, m.lastTradeDate], [true, '2025-11-05']);
  const p = pricePosition(c, m);
  assert.deepStrictEqual([p.zone, p.verdict], [null, null], '/compare reads this verdict, so it must match the company page');
  const a = analyze(c, null, NOW);
  assert.strictEqual(fourQuestions(c, a, p, null)[1].label, 'No trades in 52 weeks');
});

test('a suspended share that trades again today is not "no trades in 52 weeks" (SIBL, SAVAREFR)', () => {
  for (const code of ['SIBL', 'SAVAREFR']) {
    const row = { [code]: { code, ltp: 3.2, percent: 6.67, volume: 5000, trades: 12, open: 3.1, high: 3.2, low: 3.1 } as SnapshotRow };
    const c = withLive(stored[code], row);
    assert.deepStrictEqual([c.price, c.weekLow52, c.weekHigh52], [3.2, stored[code].weekLow52, stored[code].weekHigh52], code);
    const m = metrics(c, NOW);
    assert.deepStrictEqual([m.illiquid, m.lastTradeDate], [false, c.series.at(-1)!.date], code);
    assert.strictEqual(priceHistory(c.series, [], c.faceValue ?? null, c.price)?.illiquid ?? false, false, code);
    // No trade yet today (ltp 0 or no volume): still no trades in 52 weeks.
    assert.strictEqual(withLive(stored[code], { [code]: { ...row[code], volume: 0 } }).weekHigh52, null, code);
  }
});

test('a traded share keeps its DSE 52-week range', () => {
  const c = withLive(stored.GP, {});
  assert.deepStrictEqual([c.weekLow52, c.weekHigh52], [stored.GP.weekLow52, stored.GP.weekHigh52]);
});

test('GP: market cap is price now × shares outstanding, the same on every server copy', () => {
  const shares = stored.GP.paidUpCapital! / stored.GP.faceValue!;
  assert.strictEqual(withLive(stored.GP, live('GP', 234.2)).marketCap, 234.2 * shares);
  // Two stored copies with different DSE market caps give the same value at the same price.
  const older = { ...stored.GP, marketCap: 306_383_074_991.8 }, newer = { ...stored.GP, marketCap: 313_134_070_000 };
  assert.strictEqual(withLive(older, live('GP', 234.2)).marketCap, withLive(newer, live('GP', 234.2)).marketCap);
  // Without the share count (no paid-up capital or no face value), DSE's own figure stays.
  assert.strictEqual(withLive({ ...stored.GP, paidUpCapital: null }, live('GP', 234.2)).marketCap, stored.GP.marketCap);
  assert.strictEqual(withLive({ ...stored.GP, faceValue: null }, live('GP', 234.2)).marketCap, stored.GP.marketCap);
});

test('the valuation verdict has one wording on the company page and on /compare (GP: cheap with falling profits)', () => {
  const c = withLive(stored.GP, live('GP', 234.2));
  const m = metrics(c, NOW), p = pricePosition(c, m);
  const q = fourQuestions(c, analyze(c, null, NOW), p, null)[1];
  assert.ok(p.verdict, 'GP has a verdict');
  if (p.verdict?.key === 'trap') assert.strictEqual(p.verdict.label, 'Cheap, but profits falling');
  assert.strictEqual(q.label, p.verdict!.label);
});

test('category A text is not shown when the newest yearly dividend is under 10% (EXIMBANK 2024: none)', () => {
  const newest = dividendRecord(stored.EXIMBANK, NOW)[0];
  assert.strictEqual(categoryText('A', newest), null);
  assert.match(categoryText('A', { cashPct: 10, stockPct: null })!, /^Category A/);
  assert.match(categoryText('A', { cashPct: 5, stockPct: 5 })!, /^Category A/);
  assert.match(categoryText('Z', { cashPct: 0, stockPct: 0 })!, /^Category Z/);
  assert.match(categoryText('A', undefined)!, /^Category A/, 'no yearly record: DSE category text stays');
  assert.match(categoryText('A', { cashPct: null, stockPct: null })!, /^Category A/, 'newest year not filed yet: unknown, the text stays');
  assert.strictEqual(categoryText('A', { cashPct: 0, stockPct: null }), null, 'a filed 0% is under 10%');
});

test('a dividend with no cash part reads "10% bonus", not "—% + 10% bonus" (MONOSPOOL)', () => {
  assert.deepStrictEqual(dividendParts(null, 10), ['10% bonus']);
  assert.deepStrictEqual(dividendParts(12.5, 5), ['12.50%', '5% bonus']);
  assert.deepStrictEqual(dividendParts(10, null), ['10%']);
  assert.deepStrictEqual(dividendParts(null, null), []);
});

test('/compare: "best" is the highest value only when it is above zero; lower-is-better rows keep the lowest', () => {
  assert.strictEqual(bestKey([['GP', -3.5], ['EXIMBANK', -12]], 'high'), null);
  assert.strictEqual(bestKey([['GP', 4], ['EXIMBANK', -12]], 'high'), 'GP');
  assert.strictEqual(bestKey([['GP', 0], ['EXIMBANK', -1]], 'high'), null);
  assert.strictEqual(bestKey([['GP', 12], ['EXIMBANK', 16.7]], 'low'), 'GP');
  assert.strictEqual(bestKey([['GP', 12]], 'low'), null, 'one value is no comparison');
});

test('the last-session heading shows the year when it is not this year', () => {
  assert.strictEqual(sessionDayLabel('2025-11-05', 'en', '2026-12-02'), 'Wed 5 Nov 2025');
  assert.strictEqual(sessionDayLabel('2026-11-30', 'en', '2026-12-02'), 'Mon 30 Nov');
  assert.strictEqual(sessionDayLabel(null, 'en', '2026-12-02'), null);
});
