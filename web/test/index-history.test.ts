import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIndexPoints, pointDate } from '../lib/index-history.ts';

test('DSE index points like "1 Dec \'25" read as ISO dates', () => {
  assert.equal(pointDate("1 Dec '25"), '2025-12-01');
  assert.equal(pointDate("30 Nov '26"), '2026-11-30');
  assert.equal(pointDate("31 Feb '26"), null);
  assert.equal(pointDate('2026-11-30'), null);
  assert.equal(pointDate(undefined), null);
});

test('parse keeps dated finite points, oldest first, and survives a bad body', () => {
  const body = { key: 'DSEX', points: [{ t: "2 Dec '25", value: 4950.9 }, { t: "1 Dec '25", value: 4914.7 }, { t: 'bad', value: 1 }, { t: "3 Dec '25", value: 'x' }, { t: "4 Dec '25", value: 0 }] };
  assert.deepEqual(parseIndexPoints(body), [{ date: '2025-12-01', value: 4914.7 }, { date: '2025-12-02', value: 4950.9 }]);
  assert.deepEqual(parseIndexPoints(null), []);
  assert.deepEqual(parseIndexPoints({ points: 'x' }), []);
});
