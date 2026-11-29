import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { parseAmount, commissionFor, dateFromFileName, dedupeKey, dropOversold, fromRows, holdingsFrom, oversellError, tradeAmount, boughtAndSold, parseOrderSummary, splitNew, toRow, TRADE_COLUMNS, validateTrade, type Trade } from '../lib/trades.ts';
import { readFirstSheet, XlsxError } from '../lib/xlsx.ts';

const HEADER = ['BO Code', 'Trade Code', 'Cat', '#Buy', '#Sell', '#Orders', 'BSentQty', 'SSentQty', 'TSentQty', 'AvgPrice', 'BAvgPrice', 'SAvgPrice', 'BExecQty', 'SExecQty', 'BRemQty', 'SRemQty', 'TExecQty', 'NExecQty', 'BExecVal', 'SExecVal', 'TExecVal', 'NExecVal'];
const letters = (i: number) => String.fromCharCode(65 + i);

function brokerXlsx(rows: (string | number | null)[][]): Uint8Array {
  const strings: string[] = [];
  const sheetRows = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = `${letters(ci)}${ri + 1}`;
    if (v == null) return `<c r="${ref}"/>`;
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    strings.push(v.replace(/&/g, '&amp;'));
    return `<c r="${ref}" t="s"><v>${strings.length - 1}</v></c>`;
  }).join('')}</row>`).join('');
  return zipSync({
    'xl/sharedStrings.xml': strToU8(`<sst>${strings.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`),
  });
}

const sample = () => brokerXlsx([
  HEADER,
  ['00000', 'WALTONHIL', 'A', 1, 0, 1, 1, 0, 1, 330, 330, 0, 1, 0, null, null, 1, 1, 330, 0, 330, 330],
  ['00000', 'GP', 'A', 1, 1, 2, 3, 1, 4, 226.9, 226.9, 228.5, 3, 1, null, null, 4, 2, 680.7, 228.5, 909.2, 452.2],
  ['00000', 'BXPHARMA', 'A', 1, 0, 1, 5, 0, 5, 0, 120, 0, 0, 0, 5, null, 0, 0, 0, 0, 0, 0],
  [null, 'Total', null, 3, 1, 4, 9, 1, 10, 0, 0, 0, 4, 1, null, null, 5, 3, 1010.7, 228.5, 1239.2, 782.2],
]);

test('reads the first worksheet of an xlsx with shared strings, numbers and empty cells', () => {
  const rows = readFirstSheet(sample());
  assert.equal(rows[0][1], 'Trade Code');
  assert.deepEqual(rows[1].slice(1, 4), ['WALTONHIL', 'A', '1']);
  assert.equal(rows[1][14], '');
  assert.equal(rows.length, 5);
});

test('a non-xlsx or oversized upload gives a clear error, not a crash', () => {
  assert.throws(() => readFirstSheet(strToU8('date,code\n2026-11-19,GP')), XlsxError);
  assert.throws(() => readFirstSheet(new Uint8Array(2_000_001)), /too large/);
  assert.throws(() => readFirstSheet(zipSync({ 'readme.txt': strToU8('x') })), /no first worksheet/);
});

test('order summary becomes BUY and SELL trades; unfilled orders, the Total row and the BO code are ignored', () => {
  const { trades, errors } = parseOrderSummary(readFirstSheet(sample()), '2026-11-19');
  assert.deepEqual(errors, []);
  assert.deepEqual(trades.map((t) => [t.code, t.side, t.quantity, t.price]), [['WALTONHIL', 'BUY', 1, 330], ['GP', 'BUY', 3, 226.9], ['GP', 'SELL', 1, 228.5]]);
  assert.ok(trades.every((t) => t.date === '2026-11-19' && !t.note.includes('00000')));
});

test('a sheet without the broker columns is refused with a reason', () => {
  const { trades, errors } = parseOrderSummary([['Name', 'Amount'], ['GP', '10']], '2026-11-19');
  assert.equal(trades.length, 0);
  assert.match(errors[0], /order summary/);
});

test('the trade date is read from the broker file name', () => {
  assert.equal(dateFromFileName('order_summary_19-Nov-2026 03_45_24 PM.xlsx'), '2026-11-19');
  assert.equal(dateFromFileName('order_summary_5-Jan-2027.xlsx'), '2027-01-05');
  assert.equal(dateFromFileName('order_summary_31-Feb-2026.xlsx'), null);
  assert.equal(dateFromFileName('trades.xlsx'), null);
});

test('trade checks reject bad input with a plain reason', () => {
  const ok = { date: '2026-11-19', code: 'gp', side: 'buy', quantity: '2', price: '226.70', commission: '', note: '=HYPERLINK("x")' };
  const v = validateTrade(ok, '2026-11-20');
  assert.ok(v.ok);
  if (v.ok) assert.deepEqual(v.value, { date: '2026-11-19', code: 'GP', side: 'BUY', quantity: 2, price: 226.7, commission: null, note: 'HYPERLINK("x")', account: 'real' });
  const bad: [Record<string, unknown>, RegExp][] = [
    [{ ...ok, date: '2026-02-30' }, /real date/],
    [{ ...ok, date: '2026-11-21' }, /future/],
    [{ ...ok, code: '<script>' }, /code/],
    [{ ...ok, side: 'HOLD' }, /BUY or SELL/],
    [{ ...ok, quantity: '1.5' }, /whole number/],
    [{ ...ok, quantity: '100abc' }, /whole number/],
    [{ ...ok, quantity: '0' }, /whole number/],
    [{ ...ok, price: '-5' }, /positive/],
    [{ ...ok, price: '1e3' }, /positive/],
    [{ ...ok, commission: 'free' }, /Commission/],
    [{ ...ok, account: 'demo' }, /real or paper/],
  ];
  for (const [input, msg] of bad) {
    const r = validateTrade(input, '2026-11-20');
    assert.ok(!r.ok && msg.test(r.error), `${JSON.stringify(input)} → ${JSON.stringify(r)}`);
  }
  assert.ok(!validateTrade(null).ok);
});

const trade = (over: Partial<Trade>): Trade => ({ id: 'x', date: '2026-11-19', code: 'GP', side: 'BUY', quantity: 1, price: 100, commission: null, note: '', source: 'manual', createdAt: '2026-11-19T10:00:00Z', account: 'real', ...over });

test('holdings use average cost; a sell books realised profit and keeps the average of the rest', () => {
  const { holdings, warnings } = holdingsFrom([
    trade({ id: '1', quantity: 10, price: 100, commission: 5 }),
    trade({ id: '2', date: '2026-11-20', quantity: 10, price: 120, commission: 5 }),
    trade({ id: '3', date: '2026-11-21', side: 'SELL', quantity: 5, price: 130, commission: 2 }),
  ]);
  assert.deepEqual(warnings, []);
  const gp = holdings[0];
  assert.equal(gp.shares, 15);
  assert.equal(gp.avgCost, 110.5);
  assert.equal(gp.realised, 5 * 130 - 2 - 5 * 110.5);
  assert.equal(gp.trades, 3);
});

test('selling more than was bought is capped and warned about', () => {
  const { holdings, warnings } = holdingsFrom([trade({ quantity: 2 }), trade({ id: '2', side: 'SELL', quantity: 5, createdAt: '2026-11-19T11:00:00Z' })]);
  assert.equal(holdings[0].shares, 0);
  assert.match(warnings[0], /only 2 were bought/);
});

test('rows round-trip through the sheet format; bad rows are reported by sheet row number', () => {
  const t = trade({ id: 'abc', commission: 2.5, note: 'first buy' });
  const { trades, badRows } = fromRows([toRow(t), [], ['', '2026-11-19', 'GP', 'BUY', '1', '100'], ['id2', 'soon', 'GP', 'BUY', '1', '100']]);
  assert.deepEqual(trades.map(({ row, ...rest }) => [row, rest]), [[2, t]]);
  assert.deepEqual(badRows, [4, 5]);
});

test('the same trade imported twice has the same dedupe key', () => {
  assert.equal(dedupeKey({ date: '2026-11-19', code: 'GP', side: 'BUY', quantity: 1, price: 226.9 }), dedupeKey(trade({ price: 226.90000001, quantity: 1, date: '2026-11-19' })));
  assert.notEqual(dedupeKey(trade({})), dedupeKey(trade({ side: 'SELL' })));
});

test('an imported file cannot add trades dated in the future', () => {
  const { trades, errors } = parseOrderSummary(readFirstSheet(sample()), '2026-11-21', '2026-11-20');
  assert.equal(trades.length, 0);
  assert.match(errors[0], /future/);
});

test('on the same day a sell typed before its buy is still matched to the buy', () => {
  const { holdings, warnings } = holdingsFrom([
    trade({ id: 's', side: 'SELL', quantity: 1, price: 110, createdAt: '2026-11-19T09:00:00Z' }),
    trade({ id: 'b', side: 'BUY', quantity: 2, price: 100, createdAt: '2026-11-19T10:00:00Z' }),
  ]);
  assert.deepEqual(warnings, []);
  assert.equal(holdings[0].shares, 1);
  assert.equal(holdings[0].realised, 10);
});

test('import skips only as many identical rows as the sheet already has', () => {
  const t = { date: '2026-11-19', code: 'GP', side: 'BUY' as const, quantity: 1, price: 226.9, commission: null, note: '' };
  assert.deepEqual([splitNew([t, t], []).added.length, splitNew([t, t], [t]).added.length, splitNew([t, t], [t, t]).added.length], [2, 1, 0]);
});

test('a bad character code and an empty self-closing row do not break the reader', () => {
  const xml = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>A&#99999999;B&amp;C</t></is></c></row><row r="2"/><row r="3"><c r="A3"><v>7</v></c></row></sheetData></worksheet>';
  const rows = readFirstSheet(zipSync({ 'xl/worksheets/sheet1.xml': strToU8(xml) }));
  assert.deepEqual(rows, [['A&#99999999;B&C'], [], ['7']]);
});

test('negative amounts are never accepted, so a negative commission cannot inflate profit', () => {
  const base = { date: '2026-11-19', code: 'GP', side: 'BUY', quantity: 1, price: 100 };
  const r = validateTrade({ ...base, commission: -10 }, '2026-11-20');
  assert.ok(!r.ok && /Commission/.test(r.error));
  assert.ok(!validateTrade({ ...base, price: -5 }, '2026-11-20').ok);
});

test('account: missing or empty is real, paper is kept, and the column is written last', () => {
  const base = { date: '2026-11-19', code: 'GP', side: 'BUY', quantity: 1, price: 100 };
  const acc = (x: unknown) => { const v = validateTrade({ ...base, account: x }, '2026-11-20'); return v.ok ? v.value.account : v.error; };
  assert.deepEqual([acc(undefined), acc(''), acc('real'), acc('paper')], ['real', 'real', 'real', 'paper']);
  assert.deepEqual(toRow(trade({ account: 'paper' })).slice(-1), ['paper']);
  assert.equal(TRADE_COLUMNS.at(-1), 'account');
});

test('old 10-column rows and rows with an empty account cell read as real trades', () => {
  const old = ['id1', '2026-11-19', 'WALTONHIL', 'BUY', '1', '330', '', '', 'broker-xlsx', '2026-11-19T10:00:00Z'];
  const { trades, badRows } = fromRows([old, [...old.slice(0, 9), 'x', '']]);
  assert.deepEqual(badRows, []);
  assert.deepEqual(trades.map((t) => [t.code, t.account]), [['WALTONHIL', 'real'], ['WALTONHIL', 'real']]);
});

test('fromRows returns one account at a time (real by default); an unknown account cell is a bad row', () => {
  const rows = [toRow(trade({ id: 'r', code: 'GP' })), toRow(trade({ id: 'p', code: 'BXPHARMA', account: 'paper' })), [...toRow(trade({ id: 'z' })).slice(0, 10), 'demo']];
  assert.deepEqual(fromRows(rows).trades.map((t) => t.id), ['r']);
  assert.deepEqual(fromRows(rows, 'paper').trades.map((t) => t.id), ['p']);
  assert.deepEqual(fromRows(rows, 'all').trades.map((t) => t.id), ['r', 'p']);
  assert.deepEqual(fromRows(rows, 'paper').badRows, [4]);
});

test('holdings are kept per account: practice buys never change real holdings', () => {
  const rows = [toRow(trade({ id: 'r', quantity: 1, price: 226.9 })), toRow(trade({ id: 'p', quantity: 50, price: 200, account: 'paper' }))];
  const real = holdingsFrom(fromRows(rows).trades).holdings;
  const paper = holdingsFrom(fromRows(rows, 'paper').trades).holdings;
  assert.deepEqual(real.map((h) => [h.code, h.shares, h.avgCost]), [['GP', 1, 226.9]]);
  assert.deepEqual(paper.map((h) => [h.code, h.shares, h.avgCost]), [['GP', 50, 200]]);
});

test('broker imports are always real trades', () => {
  const { trades } = parseOrderSummary(readFirstSheet(sample()), '2026-11-19');
  assert.ok(trades.length > 0 && trades.every((t) => t.account === 'real'));
});

test('commissionFor: rate of the trade value, rounded to paisa; empty until the numbers are valid', () => {
  assert.equal(commissionFor('100', '226.70', '0.4'), '90.68');
  assert.equal(commissionFor('1', '227', '0.4'), '0.91');
  assert.equal(commissionFor('10', '50', '0'), '0.00');
  assert.equal(commissionFor('', '50', '0.4'), '');
  assert.equal(commissionFor('10', 'abc', '0.4'), '');
  assert.equal(commissionFor('10', '50', '-1'), '');
  assert.equal(commissionFor('10', '50', '6'), '');
  assert.equal(commissionFor('10', '50', ''), '');
});

test('parseOrderSummary adds the broker rate as commission; no rate keeps it empty', () => {
  const rows = [['Trade Code', 'BExecQty', 'BAvgPrice', 'SExecQty', 'SAvgPrice'], ['GP', '100', '226.70', '10', '230']];
  const withFee = parseOrderSummary(rows, '2026-11-19', '2026-11-19', '0.4').trades;
  assert.deepEqual(withFee.map((t) => [t.side, t.commission]), [['BUY', 90.68], ['SELL', 9.2]]);
  assert.deepEqual(parseOrderSummary(rows, '2026-11-19', '2026-11-19').trades.map((t) => t.commission), [null, null]);
});

const tr = (id: string, date: string, side: 'BUY' | 'SELL', quantity: number, price: number, extra: Partial<Trade> = {}): Trade =>
  ({ id, date, code: 'ACMELAB', side, quantity, price, commission: null, note: '', source: 'manual', createdAt: `${date}T00:00:0${id.length}Z`, account: 'real', ...extra });

test('a sell with no shares held is refused', () => {
  const error = oversellError([], [tr('s', '2026-11-29', 'SELL', 1, 75.5)], { id: 's' });
  assert.equal(error, 'Not saved: you held only 0 ACMELAB on 29 Nov 2026, so you cannot sell 1. Check the quantity and date, or add the missing buy first.');
});

test('a sell up to the shares held is allowed, one more is refused', () => {
  const buy = tr('b', '2026-11-20', 'BUY', 10, 70);
  assert.equal(oversellError([buy], [buy, tr('s', '2026-11-25', 'SELL', 10, 80)]), null);
  assert.match(oversellError([buy], [buy, tr('s', '2026-11-25', 'SELL', 11, 80)]) ?? '', /held only 10 ACMELAB/);
});

test('a buy and a sell on the same day count the buy first', () => {
  const buy = tr('b', '2026-11-25', 'BUY', 5, 70, { createdAt: '2026-11-25T10:00:00Z' });
  const sell = tr('s', '2026-11-25', 'SELL', 5, 72, { createdAt: '2026-11-25T09:00:00Z' });
  assert.equal(oversellError([sell], [sell, buy]), null);
  assert.equal(oversellError([buy], [buy, sell]), null);
});

test('a sell before the buy date is refused', () => {
  const buy = tr('b', '2026-11-25', 'BUY', 5, 70);
  assert.match(oversellError([buy], [buy, tr('s', '2026-11-24', 'SELL', 1, 72)]) ?? '', /held only 0/);
});

test('deleting or shrinking a buy that a later sell needs is refused', () => {
  const buy = tr('b', '2026-11-20', 'BUY', 10, 70);
  const sell = tr('s', '2026-11-25', 'SELL', 8, 80);
  assert.equal(oversellError([buy, sell], [sell], { id: 'b', deleted: true }), 'Not deleted: your sell of 8 ACMELAB on 25 Nov 2026 needs these shares; only 0 would be held then. Change or delete that sell first.');
  assert.equal(oversellError([buy, sell], [{ ...buy, quantity: 5 }, sell], { id: 'b' }), 'Not saved: your sell of 8 ACMELAB on 25 Nov 2026 needs these shares; only 5 would be held then. Change or delete that sell first.');
  assert.equal(oversellError([buy, sell], [buy]), null);
});

test('practice shares cannot be sold from the real account', () => {
  const paperBuy = tr('b', '2026-11-20', 'BUY', 10, 70, { account: 'paper' });
  assert.match(oversellError([paperBuy], [paperBuy, tr('s', '2026-11-25', 'SELL', 1, 80)]) ?? '', /held only 0/);
  assert.equal(oversellError([paperBuy], [paperBuy, tr('s', '2026-11-25', 'SELL', 1, 80, { account: 'paper' })]), null);
});

test('an old short sell does not block other changes, and it can be deleted', () => {
  const bad = tr('s', '2026-11-29', 'SELL', 1, 75.5);
  assert.equal(oversellError([bad], [bad, tr('b', '2026-11-29', 'BUY', 3, 70, { code: 'GP' })]), null);
  assert.equal(oversellError([bad], []), null);
  assert.match(oversellError([bad], [{ ...bad, quantity: 2 }]) ?? '', /cannot sell 2/);
});

test('import keeps sells covered by held or same-file buys and skips the rest', () => {
  const held = [tr('b', '2026-11-20', 'BUY', 2, 70)];
  const input = (code: string, side: 'BUY' | 'SELL', quantity: number) => ({ date: '2026-11-25', code, side, quantity, price: 80, commission: null, note: '' });
  const { kept, errors } = dropOversold(held, [input('ACMELAB', 'SELL', 2), input('GP', 'SELL', 1), input('GP', 'BUY', 3), input('BXPHARMA', 'SELL', 4)]);
  assert.deepEqual(kept.map((t) => `${t.side} ${t.code}`).sort(), ['BUY GP', 'SELL ACMELAB', 'SELL GP']);
  assert.deepEqual(errors, ['Skipped SELL 4 BXPHARMA on 25 Nov 2026: you held only 0 BXPHARMA on 25 Nov 2026, so you cannot sell 4.']);
});

test('each sell has its own realised profit after commission', () => {
  const { realisedBy } = holdingsFrom([tr('b', '2026-11-20', 'BUY', 10, 70, { commission: 10 }), tr('s1', '2026-11-25', 'SELL', 4, 80, { commission: 2 }), tr('s2', '2026-11-26', 'SELL', 6, 60)]);
  // average cost (700 + 10) / 10 = 71
  assert.equal(realisedBy.get('s1'), 4 * 80 - 2 - 4 * 71);
  assert.equal(realisedBy.get('s2'), 6 * 60 - 6 * 71);
  assert.equal(realisedBy.has('b'), false);
});

test('an old short sell moved to another code or account is checked again', () => {
  const bad = tr('s', '2026-11-29', 'SELL', 10, 75.5);
  assert.match(oversellError([bad], [{ ...bad, code: 'GP', quantity: 5 }]) ?? '', /held only 0 GP/);
  assert.match(oversellError([bad], [{ ...bad, quantity: 5, account: 'paper' }]) ?? '', /cannot sell 5/);
  assert.equal(oversellError([bad], [{ ...bad, quantity: 5 }]), null);
});

test('an imported sell that starves a later saved sell names the imported row', () => {
  const held = [tr('b', '2026-11-20', 'BUY', 5, 70), tr('s', '2026-11-25', 'SELL', 5, 80)];
  const { kept, errors } = dropOversold(held, [{ date: '2026-11-22', code: 'ACMELAB', side: 'SELL' as const, quantity: 2, price: 80, commission: null, note: '' }]);
  assert.equal(kept.length, 0);
  assert.match(errors[0], /^Skipped SELL 2 ACMELAB on 22 Nov 2026: /);
});

test('tradeAmount: buys add commission, sells take it off', () => {
  assert.equal(tradeAmount({ side: 'BUY', quantity: 10, price: 25, commission: 1 }), 251);
  assert.equal(tradeAmount({ side: 'SELL', quantity: 10, price: 25, commission: null }), 250);
});

test('Bangla digits and commas read as numbers, for the save and the commission', () => {
  assert.equal(parseAmount('২৫০'), 250);
  assert.equal(parseAmount('1,000'), 1000);
  assert.equal(commissionFor('1,000', '২৫', '0.4'), '100.00');
  assert.equal(validateTrade({ date: '2026-11-20', code: 'GP', side: 'BUY', quantity: '৫', price: '২৫০', commission: '' }, '2026-11-29').ok, true);
});

test('editing a sell that also starves a later sell names the edited sell', () => {
  const buy = tr('b', '2026-11-20', 'BUY', 10, 70);
  const s1 = tr('s1', '2026-11-21', 'SELL', 4, 80);
  const s2 = tr('s2', '2026-11-25', 'SELL', 6, 80);
  const error = oversellError([buy, s1, s2], [buy, { ...s1, quantity: 12 }, s2], { id: 's1' });
  assert.match(error ?? '', /^Not saved: you held only 10 ACMELAB on 21 Nov 2026, so you cannot sell 12\./);
});

test('boughtAndSold adds buy cost and sell proceeds after commission', () => {
  assert.deepEqual(boughtAndSold([tr('b', '2026-11-20', 'BUY', 10, 25, { commission: 1 }), tr('s', '2026-11-21', 'SELL', 4, 30, { commission: 0.5 })]), { bought: 251, sold: 119.5 });
});
