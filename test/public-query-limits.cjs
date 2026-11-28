const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PublicResult, runPublicQuery } = require('../dist/public-query');
const { safeErrorDetails } = require('../dist/upstream-error');
const fields = [{ name: 'value' }];

test('bounded results preserve fields on empty queries and escape CSV values', () => {
  assert.deepEqual(JSON.parse(new PublicResult('json').finish(fields)), { rows: [], rowCount: 0, fields: ['value'] });
  const csv = new PublicResult('csv');
  csv.row({ value: 'line one, "two"\nthree' }, fields);
  assert.equal(csv.finish(fields), 'value\r\n"line one, ""two""\nthree"');
});

for (const format of ['csv', 'json']) {
  test(format + ' caps row count and measures UTF-8 output bytes', () => {
    const rows = new PublicResult(format);
    for (let i = 0; i < 5000; i++) rows.row({ value: i }, fields);
    assert.throws(() => rows.row({ value: 5000 }, fields), { status: 413 });
    const large = new PublicResult(format);
    assert.throws(() => large.row({ value: '好'.repeat(700000) }, fields), { status: 413 });
  });
}

test('concurrent queries share four slots, and disconnect releases each client', async () => {
  const signals = Array.from({ length: 4 }, () => new AbortController());
  let released = 0;
  const pool = { connect: async () => Object.assign(new EventEmitter(), {
    connection: { stream: new EventEmitter() },
    query() {},
    release(destroy) { assert.equal(destroy, true); released++; },
  }) };
  const pending = signals.map(c => runPublicQuery(pool, 'SELECT 1', 'json', c.signal));
  await assert.rejects(runPublicQuery(pool, 'SELECT 1', 'csv'), { status: 429 });
  signals.forEach(c => c.abort());
  for (const promise of pending) await assert.rejects(promise, { status: 499 });
  assert.equal(released, 4);
});

test('upstream logs retain only numeric status and known error codes', () => {
  const err = { code: 'ECONNRESET', message: 'private fixture', config: { headers: { key: 'fixture' } },
    response: { status: 502, data: { debug: 'fixture' } } };
  assert.deepEqual(safeErrorDetails(err), { status: 502, code: 'ECONNRESET' });
  assert.deepEqual(safeErrorDetails({ code: 'private fixture' }), {});
  assert.deepEqual(safeErrorDetails(null), {});
});
