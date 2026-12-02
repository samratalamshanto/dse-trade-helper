import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costsWithBuyFee, sellNow, sellTotals } from '../lib/sell-now.ts';
import type { Trade } from '../lib/trades.ts';

const trade = (over: Partial<Trade>): Trade => ({ id: 'x', date: '2026-11-19', code: 'GP', side: 'BUY', quantity: 100, price: 100, commission: null, note: '', source: 'manual', createdAt: '2026-11-19T10:00:00Z', account: 'real', ...over });

test('a buy without a saved commission gets the rate added to its cost', () => {
  assert.equal(costsWithBuyFee([trade({})], 0.4).get('GP'), 100.4);
});

test('a buy with a saved commission keeps it, so the cost is the same', () => {
  assert.equal(costsWithBuyFee([trade({ commission: 40 })], 0.4).get('GP'), 100.4);
});

test('sold-out codes are left out', () => {
  const costs = costsWithBuyFee([trade({}), trade({ id: 'y', side: 'SELL', date: '2026-11-20', price: 110 })], 0.4);
  assert.equal(costs.has('GP'), false);
});

test('break-even sell, cash back and profit after both commissions (GP sample)', () => {
  const r = sellNow({ code: 'GP', shares: 100, price: 98.5 }, 100.4, 0.4);
  assert.equal(r.breakEven, 100.8);
  assert.equal(r.cash, 9810.6);
  assert.equal(r.fee, 39.4);
  assert.equal(r.pl, -229.4);
  assert.equal(r.gapPct?.toFixed(1), '2.3');
  assert.equal(r.reached, false);
});

test('price at or above break-even counts as reached', () => {
  assert.equal(sellNow({ code: 'GP', shares: 100, price: 100.8 }, 100.4, 0.4).reached, true);
});

test('no live price gives no sell figures, only the break-even', () => {
  const r = sellNow({ code: 'GP', shares: 100, price: null }, 100.4, 0.4);
  assert.equal(r.breakEven, 100.8);
  assert.equal(r.cash, null);
  assert.equal(r.pl, null);
  assert.equal(r.gapPct, null);
  assert.equal(r.reached, false);
});

test('totals add the rows that have a price and count the ones that do not', () => {
  const rows = [sellNow({ code: 'GP', shares: 100, price: 98.5 }, 100.4, 0.4), sellNow({ code: 'BATBC', shares: 20, price: 530 }, 512.05, 0.4), sellNow({ code: 'X', shares: 5, price: null }, 10, 0.4)];
  const t = sellTotals(rows);
  assert.equal(t.cash, 9810.6 + 10557.6);
  assert.equal(t.fee, 39.4 + 42.4);
  assert.equal(t.pl, Math.round((-229.4 + (10557.6 - 20 * 512.05)) * 100) / 100);
  assert.equal(t.noPrice, 1);
});
