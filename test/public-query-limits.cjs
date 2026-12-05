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

test('CSV protects formula-like headers and values and preserves numeric values and JSON', () => {
  const suspicious = ['=label', '+label', '-label', '@label', '  =label', '\tvalue', '\rvalue',
    '\ntext', '\uFEFF＝label', '＋label', '－label', '＠label', '@a,"b"'];
  const numeric = [-12.5, '-12.50', '+15', '-.125', '-1.25e-3', '-9007199254740993'];
  for (const value of [...suspicious, ...numeric]) {
    const csv = new PublicResult('csv');
    const json = new PublicResult('json');
    const sampleFields = [{ name: '=header' }];
    const row = { '=header': value };
    csv.row(row, sampleFields);
    json.row(row, sampleFields);
    let expected = suspicious.includes(value) ? "'" + value : String(value);
    if (/[",\r\n]/.test(expected)) expected = '"' + expected.replace(/"/g, '""') + '"';
    assert.equal(csv.finish(sampleFields), "'=header\r\n" + expected);
    assert.deepEqual(JSON.parse(json.finish(sampleFields)).rows, [row]);
  }
  assert.equal(new PublicResult('csv').finish([{ name: '@header' }]), "'@header");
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
  let connected = 0;
  let ready;
  const allConnected = new Promise(resolve => { ready = resolve; });
  const pool = { connect: async () => Object.assign(new EventEmitter(), {
    connection: { stream: new EventEmitter() },
    query(statement) { if (statement === 'BEGIN READ ONLY' && ++connected === 4) ready(); },
    release(destroy) { assert.equal(destroy, true); released++; },
  }) };
  const pending = signals.map(c => runPublicQuery(pool, 'SELECT 1', 'json', c.signal));
  await assert.rejects(runPublicQuery(pool, 'SELECT 1', 'csv'), { status: 429 });
  await allConnected;
  signals.forEach(c => c.abort());
  for (const promise of pending) await assert.rejects(promise, { status: 499 });
  assert.equal(released, 4);
});

test('SQL size, syntax and table permissions are checked before opening a connection', async () => {
  let connections = 0;
  const pool = { connect() { connections++; throw Error('connection reached'); } };
  for (const [sql, status] of [
    ["SELECT '" + '好'.repeat(5500) + "'", 413], ['SELECT (', 400], ['SELECT * FROM unknown_table', 403]
  ]) {
    await assert.rejects(runPublicQuery(pool, sql), { status });
  }
  assert.equal(connections, 0);
  await assert.rejects(runPublicQuery(pool, 'SELECT 1'), /connection reached/);
});

test('upstream logs retain only numeric status and known error codes', () => {
  const err = { code: 'ECONNRESET', message: 'private fixture', config: { headers: { key: 'fixture' } },
    response: { status: 502, data: { debug: 'fixture' } } };
  assert.deepEqual(safeErrorDetails(err), { status: 502, code: 'ECONNRESET' });
  assert.deepEqual(safeErrorDetails({ code: 'private fixture' }), {});
  assert.deepEqual(safeErrorDetails(null), {});
});
