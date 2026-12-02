import test from 'node:test';
import assert from 'node:assert/strict';
import { aboveAverage, adjustedCloses, AVERAGE_DAYS, dailySwing, dividendChange, dividendSentence, indexChange, MIN_TRADED_DAYS, ownerTrend, rankPct, sixMonthChange, stockFacts, SWING_DAYS } from '../lib/stock-facts.ts';
import { translateLine } from '../components/i18n-match.ts';
import type { IndexPoint } from '../lib/index-history.ts';
import type { Declaration, SeriesPoint } from '../lib/types.ts';

const NOW = new Date('2026-12-01T06:00:00Z');
const DAY = 86_400_000;
// One traded point per calendar day, the last on 2026-11-30.
const dateBack = (n: number) => new Date(Date.parse('2026-11-30T00:00:00Z') - n * DAY).toISOString().slice(0, 10);
const series = (prices: number[]): SeriesPoint[] => prices.map((price, i) => ({ date: dateBack(prices.length - 1 - i), price, volume: 100, trades: 5 }));
const flat = (n: number, p = 10) => Array.from({ length: n }, () => p);
const adj = (prices: number[], decls: Declaration[] = []) => adjustedCloses(series(prices), decls, 10);
const decl = (periodEnd: string, announced: string, over: Partial<Declaration> = {}): Declaration => ({ periodEnd, announced, cashPct: null, stockPct: null, ...over });

test('6-month change: close on or before 183 days back to the live price, else the last close', () => {
  const prices = [...flat(10, 50), 100, ...flat(182, 110), 118];
  assert.deepEqual(sixMonthChange(adj(prices)), { pct: 18, from: dateBack(183), to: dateBack(0) });
  assert.equal(sixMonthChange(adj(prices), 120)!.pct, 20);
  assert.equal(sixMonthChange(adj(prices), 0)!.pct, 18, 'ltp 0 before the open keeps the last close');
});

test('6-month change: short history, a series that does not reach back, bad prices and an empty series give null', () => {
  assert.equal(sixMonthChange(adj(flat(MIN_TRADED_DAYS - 1))), null);
  assert.equal(sixMonthChange(adj(flat(150))), null, '150 days do not reach 183 days back');
  assert.equal(adjustedCloses(series([10, 0, NaN, 11])).length, 2, 'zero and NaN closes are dropped');
  assert.equal(sixMonthChange([]), null);
});

test('a base close older than 213 days (a share that seldom trades) gives no 6-month change', () => {
  const s = series([...flat(400, 10), 12]).filter((p, i) => i < 150 || i > 380);
  assert.ok(s.length >= MIN_TRADED_DAYS);
  assert.equal(sixMonthChange(adjustedCloses(s)), null);
});

test('untraded days are skipped: they count as no history and no move', () => {
  const s = series([...flat(200, 10)]).map((p, i) => (i % 2 ? { ...p, volume: 0, trades: 0 } : p));
  assert.equal(adjustedCloses(s).length, 100);
  assert.equal(sixMonthChange(adjustedCloses(s)), null, '100 traded days are too few');
});

test('a bonus ex-date is not a price move: 20% bonus, close 120 -> 100 next day', () => {
  const prices = [...flat(200, 120), ...flat(SWING_DAYS, 100)];
  const bonus = [{ periodEnd: '2026-06-30', announced: '2026-08-01', recordDate: dateBack(SWING_DAYS), stockPct: 20, cashPct: 0 }];
  assert.equal(sixMonthChange(adj(prices, bonus))!.pct, 0);
  assert.equal(dailySwing(adj([...flat(2, 120), ...flat(SWING_DAYS, 100)], [{ ...bonus[0], recordDate: dateBack(SWING_DAYS) }])), 0);
  assert.ok(sixMonthChange(adj(prices))!.pct < -16, 'raw closes would show the -17% drop');
});

test('daily swing: population std dev of daily % moves over the last 60 traded days', () => {
  const up = Array.from({ length: SWING_DAYS + 1 }, (_, i) => (i % 2 ? 110 : 100));
  assert.ok(Math.abs(dailySwing(adj(up))! - 9.55) < 0.01);
  assert.equal(dailySwing(adj(flat(SWING_DAYS + 1))), 0);
  assert.equal(dailySwing(adj(flat(SWING_DAYS))), null, 'needs 61 closes');
});

const points = (values: number[]): IndexPoint[] => values.map((value, i) => ({ date: dateBack(values.length - 1 - i), value }));

test('DSEX over the same window as the stock: its close on or before the stock base date to its latest close', () => {
  const dsex = points([...flat(100, 5000), 5500, ...flat(183, 5200), 5300]);
  assert.equal(indexChange(dsex, dateBack(183)), 1.9, '5200 -> 5300');
  assert.equal(indexChange(dsex, dateBack(184)), -3.6, '5500 -> 5300');
  assert.equal(indexChange(dsex, dateBack(400)), null, 'history does not reach back');
  assert.equal(indexChange([], dateBack(10)), null, 'no index history: the stock facts still render');
  assert.equal(indexChange(dsex, dateBack(183), dateBack(1)), 0, 'ends on the stock last traded day, not today');
  assert.equal(indexChange(dsex, null), null);
});

test('DSEX against its 200-day average; null with fewer than 200 points', () => {
  assert.equal(aboveAverage(points([...flat(AVERAGE_DAYS - 1, 5000), 5100])), true);
  assert.equal(aboveAverage(points([...flat(AVERAGE_DAYS - 1, 5000), 4900])), false);
  assert.equal(aboveAverage(points(flat(AVERAGE_DAYS - 1, 5000))), null);
  assert.equal(aboveAverage([]), null);
});

test('rank: share of the other stocks beaten, both ways; null without a value or peers', () => {
  const all = [1, 2, 3, 4, 5];
  assert.equal(rankPct(5, all), 100);
  assert.equal(rankPct(1, all), 0);
  assert.equal(rankPct(3, all), 50);
  assert.equal(rankPct(1, all, false), 100, 'lowest swing is calmer than all');
  assert.equal(rankPct(null, all), null);
  assert.equal(rankPct(NaN, all), null);
  assert.equal(rankPct(3, [3, null]), null);
});

test('dividend cut: lower cash than the previous final', () => {
  const d = dividendChange([decl('2026-06-30', '2026-10-20', { cashPct: 10 }), decl('2025-06-30', '2025-10-20', { cashPct: 25 })], [], NOW)!;
  assert.equal(d.kind, 'cut');
  assert.equal(d.recent, true);
  assert.equal(dividendSentence(d), 'Declared 10% cash for 2026, down from 25% for 2025.');
});

test('dividend skip: no dividend after a paid year, with the yearly table as the previous year', () => {
  const d = dividendChange([decl('2025-12-31', '2026-03-10', { noDividend: true })], [{ year: 2024, cash: 15, stock: 0 }], NOW)!;
  assert.equal(d.kind, 'skip');
  assert.equal(dividendSentence(d), 'No dividend declared for 2025; 15% cash for 2024.');
});

test('bonus instead of cash is neither a cut nor a skip, and names both parts', () => {
  const d = dividendChange([decl('2026-06-30', '2026-10-20', { stockPct: 10 }), decl('2025-06-30', '2025-10-20', { cashPct: 25 })], [], NOW)!;
  assert.equal(d.kind, 'other');
  assert.equal(dividendSentence(d), 'Declared 10% stock, no cash for 2026; 25% cash for 2025.');
  const lessBoth = dividendChange([decl('2026-06-30', '2026-10-20', { cashPct: 15, stockPct: 15 }), decl('2025-06-30', '2025-10-20', { cashPct: 25, stockPct: 25 })], [], NOW)!;
  assert.equal(lessBoth.kind, 'cut', 'less cash and less bonus');
  assert.equal(dividendChange([decl('2026-06-30', '2026-10-20', { cashPct: 15, stockPct: 5 }), decl('2025-06-30', '2025-10-20', { cashPct: 25, stockPct: 5 })], [], NOW)!.kind, 'cut', 'less cash, same bonus');
  const both = dividendChange([decl('2026-06-30', '2026-10-20', { cashPct: 15, stockPct: 5 }), decl('2025-06-30', '2025-10-20', { cashPct: 15 })], [], NOW)!;
  assert.equal(both.kind, 'other', 'same cash plus a bonus');
});

test('dividend: raise, old declaration, interims, empty notices and missing data', () => {
  const up = dividendChange([decl('2024-06-30', '2024-10-20', { cashPct: 30 }), decl('2023-06-30', '2023-10-20', { cashPct: 20 })], [], NOW)!;
  assert.equal(up.kind, 'up');
  assert.equal(up.recent, false, 'announced more than 12 months ago');
  const withInterim = dividendChange([decl('2026-12-31', '2026-11-01', { cashPct: 5, interim: true }), decl('2025-12-31', '2026-03-01', { cashPct: 20 }), decl('2024-12-31', '2025-03-01', { cashPct: 20 })], [], NOW)!;
  assert.equal(withInterim.year, 2025, 'interims are left out');
  assert.equal(dividendChange([decl('2026-06-30', '2026-10-20'), decl('2025-06-30', '2025-10-20', { cashPct: 5 }), decl('2024-06-30', '2024-10-20', { cashPct: 5 })], [], NOW)?.year, 2025, 'a notice with no rate is not a declaration');
  assert.equal(dividendChange([decl('2026-06-30', '2026-10-20', { cashPct: 5 })], [], NOW), null, 'no previous year');
  assert.equal(dividendChange([], [{ year: 2025, cash: 10 }], NOW), null);
  assert.equal(dividendChange([decl('2025-06-30', '2026-10-20', { noDividend: true }), decl('2024-06-30', '2025-10-20', { noDividend: true })], [], NOW)?.kind, 'other', 'two years with none is not a skip');
});

test('dividend: year totals count interims, from the yearly table or from interim declarations', () => {
  // GP: final 105% for 2025 after a 110% interim; the table holds 215% for 2025 and 330% for 2024.
  const gp = dividendChange([decl('2025-12-31', '2026-02-03', { cashPct: 105 })], [{ year: 2025, cash: 215 }, { year: 2024, cash: 330 }], NOW)!;
  assert.deepEqual([gp.kind, gp.cashPct, gp.prevCashPct], ['cut', 215, 330]);
  const noTable = dividendChange([
    decl('2026-06-30', '2026-10-20', { cashPct: 10 }), decl('2026-06-30', '2026-03-01', { cashPct: 15, interim: true }),
    decl('2025-06-30', '2025-10-20', { cashPct: 25 }),
  ], [], NOW)!;
  assert.deepEqual([noTable.kind, noTable.cashPct, noTable.prevCashPct], ['other', 25, 25], 'final 10% + interim 15% is the same 25%');
  const revised = dividendChange([
    decl('2026-06-30', '2026-10-25', { cashPct: 10 }), decl('2026-06-30', '2026-10-20', { cashPct: 10 }), decl('2026-06-30', '2026-03-01', { cashPct: 15, interim: true }),
    decl('2025-06-30', '2025-10-20', { cashPct: 25 }),
  ], [], NOW)!;
  assert.equal(revised.cashPct, 25, 'a revised final for the same year keeps the interim in the total');
});

test('rate sums are compared at 2 decimals: interims 7.1 + 3.3 are the same as 10.4', () => {
  const d = dividendChange([
    decl('2026-06-30', '2026-10-20', { cashPct: 7.1 }), decl('2026-06-30', '2026-03-01', { cashPct: 3.3, interim: true }),
  ], [{ year: 2025, cash: 10.4 }], NOW)!;
  assert.deepEqual([d.kind, d.cashPct], ['other', 10.4]);
});

test('up needs more cash and no less bonus', () => {
  const k = (cur: Partial<Declaration>, prev: Partial<Declaration>) => dividendChange([decl('2026-06-30', '2026-10-20', cur), decl('2025-06-30', '2025-10-20', prev)], [], NOW)!.kind;
  assert.equal(k({ cashPct: 5 }, { stockPct: 10 }), 'other', '0 cash + 10 stock -> 5 cash + 0 stock');
  assert.equal(k({ cashPct: 5, stockPct: 10 }, { stockPct: 10 }), 'up');
});

test('every dividend sentence has its Bangla', () => {
  const cases = [
    { cashPct: 10, stockPct: 0, prevCashPct: 25, prevStockPct: 0, kind: 'cut' as const },
    { cashPct: 0, stockPct: 0, prevCashPct: 15, prevStockPct: 5, kind: 'skip' as const },
    { cashPct: 0, stockPct: 10, prevCashPct: 25, prevStockPct: 0, kind: 'cut' as const },
    { cashPct: 30, stockPct: 0, prevCashPct: 0, prevStockPct: 0, kind: 'up' as const },
  ];
  for (const c of cases) {
    const bn = translateLine(dividendSentence({ ...c, year: 2026, prevYear: 2025, announced: '2026-10-20', recent: true }));
    assert.doesNotMatch(bn, /[A-Za-z]/, bn);
  }
});

test('owner trend: latest report against the earliest in the 12 months before it', () => {
  const o = ownerTrend([
    { date: 'Jun 30, 2025 (year ended)', sponsor: 60, foreign: 1 },
    { date: 'Jun 30, 2026 (year ended)', sponsor: 51.2, foreign: 4.1, institution: 12 },
    { date: 'Sep 30, 2026', sponsor: 50, foreign: 5 },
    { date: 'Nov 30, 2026', sponsor: 49, foreign: 6.3, institution: 11.4 },
  ], NOW)!;
  assert.deepEqual(o, { sponsorFrom: 51.2, sponsorTo: 49, foreignFrom: 4.1, foreignTo: 6.3, institutionFrom: 12, institutionTo: 11.4, from: 'Jun 2026', to: 'Nov 2026', sponsorFall: 2.2, current: true });
});

test('owner trend: an old latest report is not current, so no badge shows', () => {
  const o = ownerTrend([{ date: 'Jun 30, 2024', sponsor: 55 }, { date: 'Oct 31, 2025', sponsor: 50 }], NOW)!;
  assert.equal(o.current, false);
  assert.equal(o.from, null, 'Jun 2024 is more than 12 months before Oct 2025');
});

test('owner trend: one report gives only the current split; no data gives null', () => {
  const o = ownerTrend([{ date: 'Nov 30, 2026', sponsor: 60, foreign: 0.8 }], NOW)!;
  assert.equal(o.from, null);
  assert.equal(o.sponsorFall, null);
  assert.equal(o.sponsorTo, 60);
  assert.equal(ownerTrend([]), null);
  assert.equal(ownerTrend([{ date: 'x', sponsor: null, foreign: NaN }]), null);
});

test('stockFacts ranks every company in the list and copes with missing fields', () => {
  const rise = (to: number) => series([...flat(200), to]);
  const dsex = points([...flat(AVERAGE_DAYS, 5000), 5100]);
  const f = stockFacts([{ code: 'A', series: rise(12) }, { code: 'B', series: rise(11) }, { code: 'C', series: rise(10) }, { code: 'NEW' }], NOW, dsex);
  assert.equal(f.A.change6m, 20);
  assert.equal(f.A.change6mRank, 100);
  assert.equal(f.C.change6mRank, 0);
  assert.equal(f.A.dsex6m, 2);
  assert.equal(f.A.dsexAboveAverage, true);
  assert.equal(f.A.historyDays, 201);
  assert.deepEqual(f.NEW, { historyDays: 0, change6m: null, change6mRank: null, dsex6m: null, dsexAboveAverage: true, swing: null, swingRank: null, dividend: null, owners: null });
  assert.equal(stockFacts([{ code: 'A', series: rise(12) }], NOW).A.dsex6m, null, 'without DSEX history the DSEX parts are null');
});
