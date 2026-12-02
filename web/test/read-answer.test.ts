import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAnswer, UNREADABLE_ANSWER } from '../components/read-answer.ts';

const json = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'application/json' } });

test('a 2xx answer that is good JSON resolves to it', async () => {
  assert.deepEqual(await readAnswer(json('{"rows":[]}')), { rows: [] });
});

test('a 2xx answer that is cut off or not an object rejects with a plain message, never {}', async () => {
  await assert.rejects(readAnswer(json('{"rows":[{"code":"GP"')), { message: UNREADABLE_ANSWER });
  await assert.rejects(readAnswer(json('')), { message: UNREADABLE_ANSWER });
  await assert.rejects(readAnswer(json('null')), { message: UNREADABLE_ANSWER });
});

test('a failed answer keeps the server message, or names the status', async () => {
  await assert.rejects(readAnswer(json('{"error":"Unknown company code."}', 404)), { message: 'Unknown company code.' });
  await assert.rejects(readAnswer(json('<html>', 502)), { message: 'Request failed (502)' });
});
