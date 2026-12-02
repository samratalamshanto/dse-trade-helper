import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, dhakaClock, emptyState, nextState, type NotifyInput } from '../lib/notify.ts';
import { dividendCutAlerts } from '../lib/notify-dividends.ts';
import type { CompanyRow } from '../lib/service.ts';
import type { DividendChange } from '../lib/stock-facts.ts';

const clock = dhakaClock(Date.parse('2026-11-19T05:00:00Z'));
const change = (over: Partial<DividendChange> = {}): DividendChange => ({ kind: 'cut', year: 2026, cashPct: 10, stockPct: 0, prevYear: 2025, prevCashPct: 25, prevStockPct: 0, announced: '2026-11-14', recent: true, ...over });
const row = (code: string, dividend: DividendChange | null) => ({ code, facts: { historyDays: 260, change6m: null, change6mRank: null, dsex6m: null, dsexAboveAverage: null, swing: null, swingRank: null, dividend, owners: null } }) as unknown as CompanyRow;
const input = (companies: CompanyRow[], over: Partial<NotifyInput> = {}): NotifyInput => ({
  clock, plans: [], holdings: [], owned: [], rangeRules: [], rangeRows: [], watchlist: ['ALPHA'], lastBuyDates: {}, dayPl: null, picks: [], companies, low52Enabled: false, ...over,
});

test('a new cut on a watched stock gives one alert with the facts sentence', () => {
  const [a, ...rest] = dividendCutAlerts(input([row('ALPHA', change()), row('OTHER', change())]), 'https://x');
  assert.equal(rest.length, 0, 'OTHER is not watched or owned');
  assert.equal(a.key, 'divcut:ALPHA:2026');
  assert.match(a.text, /ALPHA — dividend cut/);
  assert.match(a.text, /Declared 10% cash for 2026, down from 25% for 2025\./);
  assert.match(a.text, /https:\/\/x\/c\/ALPHA/);
});

test('owned shares count, a skip is named, and old, raised or other changes stay quiet', () => {
  const owned = [{ code: 'BETA', shares: 10, avgCost: 1 }, { code: 'SOLD', shares: 0, avgCost: 1 }];
  const alerts = dividendCutAlerts(input([
    row('BETA', change({ kind: 'skip', cashPct: 0 })), row('SOLD', change()),
    row('ALPHA', change({ announced: '2026-10-01' })),
  ], { owned, watchlist: ['ALPHA'] }), 'https://x');
  assert.deepEqual(alerts.map((a) => a.key), ['divcut:BETA:2026']);
  assert.match(alerts[0].text, /BETA — no dividend declared/);
  for (const kind of ['up', 'other'] as const) assert.equal(dividendCutAlerts(input([row('ALPHA', change({ kind }))]), 'https://x').length, 0);
  assert.equal(dividendCutAlerts(input([row('ALPHA', null)]), 'https://x').length, 0);
  assert.equal(dividendCutAlerts({ ...input([]), companies: undefined }, 'https://x').length, 0);
});

test('the alert is sent once: its key stays in the saved state', () => {
  const inp = input([row('ALPHA', change())]);
  const first = decide(inp, emptyState()).due.filter((a) => a.key.startsWith('divcut:'));
  assert.equal(first.length, 1);
  const state = nextState(emptyState(), inp, first.map((a) => a.key), [], '2026-11-19T05:00:00Z');
  assert.equal(decide(inp, state).due.filter((a) => a.key.startsWith('divcut:')).length, 0);
});

test('a corrected re-announcement of the same year is not sent again', () => {
  const first = input([row('ALPHA', change())]);
  const keys = decide(first, emptyState()).due.filter((a) => a.key.startsWith('divcut:')).map((a) => a.key);
  const state = nextState(emptyState(), first, keys, [], '2026-11-19T05:00:00Z');
  const corrected = input([row('ALPHA', change({ announced: '2026-11-17', cashPct: 12 }))]);
  assert.equal(decide(corrected, state).due.filter((a) => a.key.startsWith('divcut:')).length, 0);
});
