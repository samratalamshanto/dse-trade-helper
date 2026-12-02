import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampPage, pageCount, pageWindow, parsePageSize } from '../lib/paging.ts';

test('17 pages: first, middle and last page windows', () => {
  assert.deepEqual(pageWindow(1, 17), [1, 2, 3, 'gap', 17]);
  assert.deepEqual(pageWindow(2, 17), [1, 2, 3, 'gap', 17]);
  assert.deepEqual(pageWindow(9, 17), [1, 'gap', 8, 9, 10, 'gap', 17]);
  assert.deepEqual(pageWindow(17, 17), [1, 'gap', 15, 16, 17]);
});

test('a gap of one page shows that page instead of a gap', () => {
  assert.deepEqual(pageWindow(4, 17), [1, 2, 3, 4, 5, 'gap', 17]);
  assert.deepEqual(pageWindow(14, 17), [1, 'gap', 13, 14, 15, 16, 17]);
});

test('one or two pages, and 0 rows', () => {
  assert.deepEqual(pageWindow(1, 1), [1]);
  assert.deepEqual(pageWindow(2, 2), [1, 2]);
  assert.equal(pageCount(0, 25), 1);
  assert.equal(pageCount(25, 25), 1);
  assert.equal(pageCount(26, 25), 2);
  assert.equal(pageCount(412, Infinity), 1);
});

test('?page= clamps: past the end is the last page, junk is page 1', () => {
  assert.equal(clampPage('99', 17), 17);
  assert.equal(clampPage('9', 17), 9);
  for (const junk of ['abc', '0', '-3', '2.5', '', null]) assert.equal(clampPage(junk, 17), 1, String(junk));
  assert.equal(clampPage('5', pageCount(0, 25)), 1);
});

test('stored page size: 25, 50, 100 or all; anything else is 25', () => {
  assert.equal(parsePageSize('10'), 10);
  assert.equal(parsePageSize('50'), 50);
  assert.equal(parsePageSize('all'), Infinity);
  for (const bad of [null, '', '7', 'abc']) assert.equal(parsePageSize(bad), 25);
});
