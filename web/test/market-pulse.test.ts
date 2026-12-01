import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Snapshot, SnapshotRow } from '../lib/dse.ts';
import { decodeEntities, dsexVsAverage, feedNotices, isPreOpen, newestNotices, parseBsecPress, pointDate, shareAverage, shownMacro, todayFigures, top10Share, validDay, validMacro, type Macro, type MarketDay } from '../lib/market-pulse.ts';

const row = (code: string, ltp: number, value: number) => ({ code, ltp, value }) as SnapshotRow;
const snap = (dailyTotals: Snapshot['market']['dailyTotals'] = []) => ({ market: { breadth: { advanced: 142, declined: 201, unchanged: 48 }, dailyTotals } }) as unknown as Snapshot;
const day = (date: string, top10Share: number | null = 30): MarketDay => ({ date, advanced: 1, declined: 2, unchanged: 3, top10Share });

test('top-10 share is the 10 biggest values over the total, in percent', () => {
  const rows = [...Array.from({ length: 10 }, (_, i) => row('A' + i, 1, 4)), ...Array.from({ length: 20 }, (_, i) => row('B' + i, 1, 3))];
  assert.equal(top10Share(rows), 40); // 40 of 100
  assert.equal(top10Share([row('X', 0, 0)]), null);
});

test('pre-open is when every ltp is 0', () => {
  assert.equal(isPreOpen([row('A', 0, 0), row('B', 0, 0)]), true);
  assert.equal(isPreOpen([row('A', 0, 0), row('B', 5.1, 2)]), false);
});

test('a trading day uses the live breadth and share', () => {
  const f = todayFigures(snap(), [row('A', 10, 60), row('B', 5, 40)], [], '2026-12-01');
  assert.deepEqual(f, { date: '2026-12-01', advanced: 142, declined: 201, unchanged: 48, top10Share: 100, live: true });
});

test('pre-open shows the last stored day with its date, never zeros', () => {
  const zeros = [row('A', 0, 0)];
  const daily = [{ date: '2026-11-30', turnover: 1, volume: 1, trades: 1, advanced: 141, declined: 188, unchanged: 55 }];
  assert.deepEqual(todayFigures(snap(daily), zeros, [day('2026-11-30', 29)], null), { ...day('2026-11-30', 29), live: false });
  // No stored day yet: DSE's own last daily total, share unknown.
  assert.deepEqual(todayFigures(snap(daily), zeros, [], null), { date: '2026-11-30', advanced: 141, declined: 188, unchanged: 55, top10Share: null, live: false });
  // A stored day older than DSE's last daily total loses.
  assert.equal(todayFigures(snap(daily), zeros, [day('2026-11-27')], null)?.date, '2026-11-30');
  assert.equal(todayFigures(snap([]), zeros, [], null), null);
});

test('30-day average is "building" until 20 earlier days exist, and uses at most 30', () => {
  const days = (n: number) => Array.from({ length: n }, (_, i) => day(`2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, i));
  assert.deepEqual(shareAverage(days(19), '2027-01-01'), { avg: null, days: 19 });
  assert.deepEqual(shareAverage(days(20), '2027-01-01'), { avg: 9.5, days: 20 });
  const forty = days(40);
  assert.deepEqual(shareAverage(forty, '2027-01-01'), { avg: 24.5, days: 30 }); // values 10..39
  assert.equal(shareAverage(forty, forty[25].date).days, 26, 'the shown day counts; later days do not');
  assert.equal(shareAverage([day('2026-01-01', null)], '2027-01-01').days, 0);
});

test('DSEX above or below its 200-day average; the shown day is not in its own average', () => {
  const day0 = Date.UTC(2026, 0, 1);
  const pts = Array.from({ length: 240 }, (_, i) => ({ date: new Date(day0 + i * 86_400_000).toISOString().slice(0, 10), value: i < 39 ? 0 : 100 }));
  pts[239] = { ...pts[239], value: 300 }; // today's point, already in DSE's history
  const today = pts[239].date;
  assert.deepEqual(dsexVsAverage(pts, null, today), { value: 300, avg: 100, above: true }, 'avg of the 200 days before today');
  assert.deepEqual(dsexVsAverage(pts, 90, today), { value: 90, avg: 100, above: false });
  // Before today's point is added, every point counts.
  assert.deepEqual(dsexVsAverage(pts.slice(0, 239), null, today), { value: 100, avg: 100, above: false });
  assert.equal(dsexVsAverage(pts.slice(0, 200), null, pts[199].date), null, 'only 199 earlier days');
});

test('DSE index-history labels become ISO dates', () => {
  assert.equal(pointDate("1 Dec '26"), '2026-12-01');
  assert.equal(pointDate("29 Nov '26"), '2026-11-29');
  assert.equal(pointDate("31 Feb '26"), null);
  assert.equal(pointDate('Dec 1'), null);
});

test('stored days are validated', () => {
  assert.deepEqual(validDay(day('2026-12-01')), day('2026-12-01'));
  assert.equal(validDay({ ...day('2026-12-01'), top10Share: 140 }), null);
  assert.equal(validDay({ ...day('1 Dec'), top10Share: 1 }), null);
  assert.equal(validDay(day('2026-02-30')), null, 'not a real date');
  assert.equal(validDay({ ...day('2026-12-01'), advanced: -1 }), null);
  assert.equal(validDay({ ...day('2026-12-01'), declined: 2.5 }), null);
  assert.equal(validDay(null), null);
});

test('market-wide feed rows keep their exact title; repeats show once with the first date, newest first', () => {
  const rows = [
    { code: 'EXCH', date: '01 Dec 2026', summary: 'DSE NEWS: Greetings Message' },
    { code: 'REGL', date: '01 Dec 2026', summary: 'BSEC NEWS: Awareness Message for Investors' },
    { code: 'TECHNODRUG', date: '01 Dec 2026', summary: 'TECHNODRUG: Change of Venue' },
    { code: 'EXCH', date: '30 Nov 2026', summary: 'DSE NEWS: Greetings Message' },
    { code: 'EXCH', date: '26 Nov 2026', summary: 'DSE NEWS: Message for the claimants of Moshihor Securities Limited' },
    { code: 'REGL', date: '29 Nov 2026', summary: 'BSEC NEWS: Awareness Message for Investors' },
    { code: 'EXCH', date: 'bad', summary: 'DSE NEWS: no date' },
  ];
  const items = feedNotices(rows);
  assert.equal(items.length, 5);
  assert.deepEqual(items.map((x) => x.source), ['DSE', 'BSEC', 'DSE', 'DSE', 'BSEC']);
  const shown = newestNotices(items);
  assert.deepEqual(shown.map((x) => [x.date, x.title]), [
    ['2026-11-30', 'DSE NEWS: Greetings Message'],
    ['2026-11-29', 'BSEC NEWS: Awareness Message for Investors'],
    ['2026-11-26', 'DSE NEWS: Message for the claimants of Moshihor Securities Limited'],
  ]);
  assert.equal(newestNotices([...items, ...items, ...items], 2).length, 2);
});

test('BSEC press-release table rows parse into date, exact title and PDF link', () => {
  const html = `<table><thead><tr><th>Date</th><th>Press Title</th></tr></thead><tbody>
    <tr><td>
        December 01, 2026
      </td><td style="text-align: left;"><a href="https://sec.gov.bd/storage/press_releases/1_press-release.pdf" target="_blank">
          ১০৪১তম কমিশন সভা।
        </a></td></tr>
    <tr><td>November 21, 2026</td><td><a href="https://sec.gov.bd/storage/x.pdf">Rumours &amp; warnings</a></td></tr>
    <tr><td>November 20, 2026</td><td><a href="https://evil.example/x.pdf">not BSEC</a></td></tr>
    <tr><td>November 19, 2026</td><td><a href="https://sec.gov.bd.evil.example/x.pdf">lookalike host</a></td></tr>
    <tr><td>November 18, 2026</td><td><a href="javascript:alert(1)">script link</a></td></tr>
    <tr><td>November 17, 2026</td><td><a href="http://sec.gov.bd/x.pdf">plain http</a></td></tr>
    <tr><td>November 16, 2026</td><td><a href="https://sec.gov.bd/view?id=7&amp;lang=en">Rumours &#8211; warnings &#x2014; &ldquo;notice&rdquo;&hellip; &#0; &bogus;</a></td></tr>
    <tr><td><span><strong>November 15, 2026</strong></span></td><td><p><a href="https://sec.gov.bd/n.pdf"><span>Nested</span> <b>title</b></a></p></td></tr>
  </tbody></table>`;
  assert.deepEqual(parseBsecPress(html), [
    { source: 'BSEC', via: 'bsec-press', title: '১০৪১তম কমিশন সভা।', date: '2026-12-01', url: 'https://sec.gov.bd/storage/press_releases/1_press-release.pdf' },
    { source: 'BSEC', via: 'bsec-press', title: 'Rumours & warnings', date: '2026-11-21', url: 'https://sec.gov.bd/storage/x.pdf' },
    { source: 'BSEC', via: 'bsec-press', title: 'Rumours – warnings — “notice”… &#0; &bogus;', date: '2026-11-16', url: 'https://sec.gov.bd/view?id=7&lang=en' },
    { source: 'BSEC', via: 'bsec-press', title: 'Nested title', date: '2026-11-15', url: 'https://sec.gov.bd/n.pdf' },
  ]);
  assert.equal(decodeEntities('&#128512; &#xD800; &#1114112;'), '\u{1F600} &#xD800; &#1114112;', 'surrogates and out-of-range code points stay as written');
  assert.equal(decodeEntities('&constructor; &toString; &AMP;'), '&constructor; &toString; &', 'names on the object prototype are not entities');
  assert.deepEqual(parseBsecPress('<html>changed layout</html>'), []);
});

test('macro.json: the committed file is valid; broken files name the problem', () => {
  const file = JSON.parse(readFileSync(new URL('../data/macro.json', import.meta.url), 'utf8'));
  const ok = validMacro(file);
  assert.ok('macro' in ok, JSON.stringify(ok));
  assert.equal(ok.macro.checkedBy, null, 'seeded values wait for the owner to check them');
  assert.match((validMacro(null) as { error: string }).error, /object/);
  assert.match((validMacro({ ...file, policyRate: { ...file.policyRate, value: '9.5' } }) as { error: string }).error, /policyRate/);
  assert.match((validMacro({ ...file, usdBdt: { ...file.usdBdt, url: 'http://x' } }) as { error: string }).error, /usdBdt/);
  assert.match((validMacro({ ...file, inflation: { ...file.inflation, month: '2026-13' } }) as { error: string }).error, /inflation/);
  assert.match((validMacro({ ...file, events: [{ label: 'x', month: 'Jan' }] }) as { error: string }).error, /events/);
  assert.match((validMacro({ ...file, checkedOn: 'yesterday' }) as { error: string }).error, /checked/);
  assert.ok('macro' in validMacro({ ...file, checkedBy: 'owner', checkedOn: '2026-12-02' }, '2026-12-02'));
  const today = '2026-12-01';
  assert.match((validMacro({ ...file, policyRate: { ...file.policyRate, value: 0 } }, today) as { error: string }).error, /policyRate/);
  assert.match((validMacro({ ...file, usdBdt: { ...file.usdBdt, value: -1 } }, today) as { error: string }).error, /usdBdt/);
  assert.match((validMacro({ ...file, usdBdt: { ...file.usdBdt, date: '2026-11-31' } }, today) as { error: string }).error, /usdBdt/, 'not a real date');
  assert.match((validMacro({ ...file, usdBdt: { ...file.usdBdt, date: '2026-12-02' } }, today) as { error: string }).error, /usdBdt/, 'future date');
  assert.match((validMacro({ ...file, inflation: { ...file.inflation, month: '2027-01' } }, today) as { error: string }).error, /inflation/, 'future month');
});

test('the strip shows only once the owner checked the file, and drops values past their age limit', () => {
  const file = JSON.parse(readFileSync(new URL('../data/macro.json', import.meta.url), 'utf8'));
  const m = (over: object) => (validMacro({ ...file, ...over }, '2026-12-01') as { macro: Macro }).macro;
  assert.equal(shownMacro(m({})), null, 'checkedBy null hides the strip');
  const checked = m({ checkedBy: 'owner', checkedOn: '2026-12-01', usdBdt: { ...file.usdBdt, date: '2026-11-01' }, inflation: { ...file.inflation, month: '2026-09' } });
  const fresh = shownMacro(checked, '2026-12-01');
  assert.equal(fresh?.usdBdt?.value, file.usdBdt.value);
  assert.equal(fresh?.inflation?.month, '2026-09', '3 months old is still shown');
  const later = shownMacro(checked, '2027-01-01');
  assert.equal(later?.usdBdt, null, 'USD/BDT older than 45 days');
  assert.equal(later?.inflation, null, 'inflation older than 3 months');
  assert.equal(later?.policyRate.value, file.policyRate.value, 'the policy rate has no age limit: it holds until it changes');
});
