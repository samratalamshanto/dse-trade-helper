import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHECK_KEYS } from '../lib/check-keys.ts';
import { byCategoryImportance, categoryChanges, categoryDown, gradeAll, gradeRules, ruleTooEarly, isRight, scorecard, scorecardTooEarly, snapshotDue, validSnapshot, weakestGroup, type DaySnapshot } from '../lib/scorecard.ts';

const call = (code: string, signal: string, price: number) => ({ code, signal, score: 50, fraud: 'clean', price });
const day = (date: string, dsex: number, calls: ReturnType<typeof call>[]): DaySnapshot => ({ date, dsex, calls });

test('research is right when the stock beats DSEX; avoid and caution when it lags', () => {
  assert.equal(isRight('research', 2), true);
  assert.equal(isRight('research', -0.1), false);
  assert.equal(isRight('avoid', -3), true);
  assert.equal(isRight('caution', 1), false);
  assert.equal(isRight('research', 0), false);
});

test('one-day grades use the next snapshot: excess = stock return minus DSEX return, in points', () => {
  const snaps = [
    day('2026-11-16', 1000, [call('AAA', 'research', 100), call('BBB', 'avoid', 50), call('CCC', 'neutral', 10)]),
    day('2026-11-17', 1010, [call('AAA', 'research', 103), call('BBB', 'avoid', 52), call('CCC', 'neutral', 11)]),
  ];
  const { grades, pending } = gradeAll(snaps);
  const aaa = grades.find((g) => g.code === 'AAA' && g.horizon === 1);
  const bbb = grades.find((g) => g.code === 'BBB' && g.horizon === 1);
  assert.ok(aaa && bbb);
  assert.ok(Math.abs(aaa.excess - 2) < 1e-9); // +3% vs +1%
  assert.equal(aaa.right, true);
  assert.ok(Math.abs(bbb.excess - 3) < 1e-9); // +4% vs +1%: avoid was wrong
  assert.equal(bbb.right, false);
  assert.equal(grades.some((g) => g.code === 'CCC'), false, 'neutral is never graded');
  // Day 1: AAA,BBB wait for 5 and 20; day 2: AAA,BBB wait for 1, 5, 20 → 2*2 + 2*3.
  assert.equal(pending, 10);
});

test('a missing later price falls back to the stored series, and is skipped (never NaN) when absent there too', () => {
  const snaps = [
    day('2026-11-16', 1000, [call('AAA', 'research', 100), call('BBB', 'caution', 20)]),
    day('2026-11-17', 1000, []),
  ];
  const { grades } = gradeAll(snaps, { AAA: [{ date: '2026-11-17', price: 95 }] });
  assert.equal(grades.length, 1);
  assert.equal(grades[0].code, 'AAA');
  assert.ok(Math.abs(grades[0].excess + 5) < 1e-9);
  assert.ok(grades.every((g) => Number.isFinite(g.excess)));
});

test('5-day horizon counts recorded sessions, and the report aggregates by signal and horizon', () => {
  const dates = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-08'];
  // DSEX flat at 1000; AAA (research) rises 1 taka a day; BBB (avoid) falls 1 a day.
  const snaps = dates.map((d, i) => day(d, 1000, [call('AAA', 'research', 100 + i), call('BBB', 'avoid', 100 - i)]));
  const r = scorecard(snaps);
  assert.equal(r.since, '2026-11-01');
  assert.equal(r.days, 6);
  const r5 = r.bySignal.research[5];
  assert.equal(r5.n, 1);
  assert.equal(r5.pctRight, 100);
  assert.ok(Math.abs((r5.avgExcess as number) - 5) < 1e-9); // 100 → 105 over 5 sessions
  assert.equal(r.bySignal.avoid[1].n, 5);
  assert.equal(r.bySignal.avoid[1].pctRight, 100);
  assert.equal(r.bySignal.caution[1].n, 0);
  assert.equal(r.bySignal.caution[1].pctRight, null);
  assert.equal(r.best[0].code, 'AAA');
  assert.equal(r.best[0].horizon, 5, 'best uses the longest graded horizon');
  assert.equal(r.worst.length, 0, 'no call went against us');
});

test('weakest group is the lowest share right; null before any grade', () => {
  assert.equal(weakestGroup(scorecard([]).bySignal), null);
  const snaps = [
    day('2026-11-16', 1000, [call('AAA', 'research', 100), call('BBB', 'avoid', 100)]),
    day('2026-11-17', 1000, [call('AAA', 'research', 99), call('BBB', 'avoid', 98)]),
  ];
  const r = scorecard(snaps);
  const w = weakestGroup(r.bySignal);
  assert.equal(w?.signal, 'research');
  assert.equal(w?.group.pctRight, 0);
  assert.equal(r.worst[0].code, 'AAA');
});

test('snapshot validation rejects bad headers and drops bad calls', () => {
  assert.equal(validSnapshot(null), null);
  assert.equal(validSnapshot({ date: '20-11-2026', dsex: 5500, calls: [] }), null);
  assert.equal(validSnapshot({ date: '2026-11-19', dsex: 0, calls: [] }), null);
  const s = validSnapshot({ date: '2026-11-19', dsex: 5505.6, calls: [call('GP', 'research', 300), call('bad code', 'research', 1), call('X', 'maybe', 1), call('Y', 'avoid', 0)] });
  assert.deepEqual(s?.calls.map((c) => c.code), ['GP']);
});

test('scorecard.days is below 20 for fewer than 20 snapshots and 20+ when enough exist', () => {
  const make = (n: number) => Array.from({ length: n }, (_, i) => day(`2026-10-${String(i + 1).padStart(2, '0')}`, 1000, []));
  assert.ok(scorecard(make(19)).days < 20, '19 days is too early');
  assert.ok(scorecard(make(20)).days >= 20, '20 days is enough');
  assert.equal(scorecard(make(0)).days, 0);
});

test('snapshot is due Sunday to Thursday from 14:45 Dhaka time', () => {
  const at = (iso: string) => Date.parse(iso); // UTC; Dhaka = UTC+6
  assert.equal(snapshotDue(at('2026-11-19T08:44:00Z')), false); // Thu 14:44
  assert.equal(snapshotDue(at('2026-11-19T08:45:00Z')), true); // Thu 14:45
  assert.equal(snapshotDue(at('2026-11-20T10:00:00Z')), false); // Fri
  assert.equal(snapshotDue(at('2026-11-21T10:00:00Z')), false); // Sat
  assert.equal(snapshotDue(at('2026-11-22T09:00:00Z')), true); // Sun 15:00
});

test('laptop dev reads scorecard days from its own cache and the committed data/ folder, one per date', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { readAll } = await import('../lib/scorecard-store.ts');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scorecard-'));
  const day = (date: string, dsex: number) => JSON.stringify({ date, dsex, calls: [] });
  fs.mkdirSync(path.join(tmp, 'data', 'scorecard'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.cache-data', 'scorecard'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'data', 'scorecard', '2026-11-19.json'), day('2026-11-19', 5500));
  fs.writeFileSync(path.join(tmp, 'data', 'scorecard', '2026-11-20.json'), day('2026-11-20', 5600));
  fs.writeFileSync(path.join(tmp, '.cache-data', 'scorecard', '2026-11-20.json'), day('2026-11-20', 5601));
  const cwd = process.cwd();
  const env = process.env.NODE_ENV;
  try {
    process.chdir(tmp);
    (process.env as Record<string, string>).NODE_ENV = 'development';
    const all = readAll();
    assert.deepEqual(all.map((s) => [s.date, s.dsex]), [['2026-11-19', 5500], ['2026-11-20', 5601]]);
  } finally {
    process.chdir(cwd);
    if (env === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
    else (process.env as Record<string, string>).NODE_ENV = env;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('scorecard figures wait for 20 trading days', () => {
  assert.equal(scorecardTooEarly(undefined), true);
  assert.equal(scorecardTooEarly(0), true);
  assert.equal(scorecardTooEarly(19), true);
  assert.equal(scorecardTooEarly(20), false);
});

const cat = (code: string, category?: string, pass?: string[]) => ({ ...call(code, 'neutral', 10), ...(category ? { category } : {}), ...(pass ? { pass } : {}) });

test('category changes: old files without a category, first appearance and no change give nothing; A→Z and Z→B are listed', () => {
  const snaps = [
    day('2026-11-16', 1000, [cat('AAA'), cat('BBB')]),
    day('2026-11-17', 1000, [cat('AAA', 'A'), cat('BBB', 'Z')]),
    day('2026-11-18', 1000, [cat('AAA', 'A'), cat('BBB', 'Z'), cat('NEW', 'N')]),
    day('2026-11-19', 1000, [cat('AAA', 'Z'), cat('NEW', 'N')]),
    day('2026-11-20', 1000, [cat('AAA', 'Z'), cat('BBB', 'B')]),
  ];
  assert.deepEqual(categoryChanges(snaps), [
    { code: 'AAA', from: 'A', to: 'Z', date: '2026-11-19' },
    { code: 'BBB', from: 'Z', to: 'B', date: '2026-11-20' },
  ]);
});

test('a move toward Z is down (amber); a move away from Z or between B and N is not', () => {
  assert.deepEqual([['A', 'B'], ['B', 'Z'], ['N', 'Z'], ['A', 'Z']].map(([from, to]) => categoryDown({ from, to })), [true, true, true, true]);
  assert.deepEqual([['B', 'A'], ['Z', 'B'], ['N', 'A'], ['B', 'N']].map(([from, to]) => categoryDown({ from, to })), [false, false, false, false]);
});

test('validSnapshot keeps old calls, and drops only a malformed category or pass, not the call', () => {
  const s = validSnapshot({ date: '2026-11-16', dsex: 1000, calls: [call('OLD', 'neutral', 10), cat('NEW', 'A', ['profit']), { ...call('BAD', 'neutral', 10), category: 7, pass: 'profit' }] });
  assert.deepEqual(s?.calls.map((c) => [c.code, c.category, c.pass]), [['OLD', undefined, undefined], ['NEW', 'A', ['profit']], ['BAD', undefined, undefined]]);
  assert.equal('pass' in (s?.calls[2] ?? {}), false);
});

// 23 trading days, DSEX flat. AAA passes "profit" and rises 1 a day; BBB fails it and falls. Day 0 is an old file without check results.
const ruleSnaps = (n: number) => Array.from({ length: n }, (_, i) => day(`2026-10-${String(i + 1).padStart(2, '0')}`, 1000, i === 0 ? [cat('AAA'), cat('BBB')] : [
  { ...cat('AAA', 'A', ['profit', 'catA']), price: 100 + i },
  { ...cat('BBB', 'B', []), price: 100 - i },
]));

test('rule grading: passed vs failed share that beat DSEX after 20 days; days counts only snapshots with check results', () => {
  const rules = gradeRules(ruleSnaps(23));
  assert.deepEqual(rules.map((r) => r.key), CHECK_KEYS);
  const profit = rules.find((r) => r.key === 'profit')!;
  assert.equal(profit.days, 22);
  // Index 1 and 2 have check results and a snapshot 20 days later.
  const g = profit.byHorizon[20];
  assert.deepEqual([g.passed.n, g.passed.right, g.passed.pctRight], [2, 2, 100]);
  assert.deepEqual([g.failed.n, g.failed.right, g.failed.pctRight], [2, 0, 0]);
  assert.ok(Math.abs((g.passed.avgExcess as number) - ((121 / 101 - 1) * 100 + (122 / 102 - 1) * 100) / 2) < 1e-9);
  const liquid = rules.find((r) => r.key === 'liquid')!;
  assert.deepEqual([liquid.byHorizon[20].passed.n, liquid.byHorizon[20].failed.n], [0, 4]);
});

test('a rule is too early at 20 days of data (no 20-day grade exists yet) and with fewer than 30 graded companies', () => {
  const r20 = gradeRules(ruleSnaps(21)).find((r) => r.key === 'profit')!;
  assert.equal(r20.days, 20);
  assert.equal(r20.byHorizon[20].passed.n, 0);
  assert.equal(ruleTooEarly(r20), true);
  const at = (days: number, n: number) => ({ key: 'profit' as const, days, byHorizon: { 20: { passed: { n, right: 0, pctRight: 0, avgExcess: 0 }, failed: { n: 0, right: 0, pctRight: null, avgExcess: null } } } });
  assert.equal(ruleTooEarly(at(21, 29)), true);
  assert.equal(ruleTooEarly(at(21, 30)), false);
  assert.equal(ruleTooEarly(at(20, 500)), true);
});

test('home order: moves into Z first, then newest, then code', () => {
  const ch = (code: string, to: string, date: string) => ({ code, from: 'A', to, date });
  const list = [ch('BBB', 'B', '2026-12-01'), ch('AAA', 'B', '2026-12-01'), ch('ZZZ', 'Z', '2026-11-20'), ch('NEW', 'B', '2026-11-25'), ch('ZAA', 'Z', '2026-11-28')];
  assert.deepEqual([...list].sort(byCategoryImportance).map((c) => c.code), ['ZAA', 'ZZZ', 'AAA', 'BBB', 'NEW']);
});
