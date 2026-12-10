const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rootCertificates } = require('node:tls');
const { X509Certificate } = require('node:crypto');
const { databaseOptions } = require('../sql/postgres.cjs');
const { safeErrorDetails } = require('../dist/upstream-error');

const host = 'dpg-example-a';
const url = 'postgres://reader:fixture@' + host + '/snapshots';
const leaf = new X509Certificate(rootCertificates[0]);
const env = { RENDER: 'true', SNAPSHOT_DB_HOST: host, SNAPSHOT_DB_CERT: leaf.raw.toString('base64') };

test('private DB requires its enrolled host, port, and certificate', () => {
  for (const wrong of [url.replace(host, 'dpg-other-a'), url.replace(host, host + ':5433'), url.replace('postgres:', 'http:')])
    assert.throws(() => databaseOptions(wrong, env));
  assert.throws(() => databaseOptions(url, { ...env, SNAPSHOT_DB_CERT: '' }));
  assert.throws(() => databaseOptions(url, { ...env, SNAPSHOT_DB_HOST: '' }));
  const { ssl, host: actualHost, user } = databaseOptions(url + '?sslmode=disable&host=wrong&user=wrong', env);
  assert.equal(actualHost, host);
  assert.equal(user, 'reader');
  assert.equal(ssl.rejectUnauthorized, true);
  assert.equal(ssl.minVersion, 'TLSv1.2');
  assert.equal(ssl.checkServerIdentity(host, leaf), undefined);
  assert.ok(ssl.checkServerIdentity('dpg-other-a', leaf) instanceof Error);
  const mismatch = ssl.checkServerIdentity(host, new X509Certificate(rootCertificates[1]));
  assert.deepEqual(safeErrorDetails(mismatch), { code: 'DB_TLS_PIN_MISMATCH' });
});

test('a rotated self-signed leaf produces a useful log code without connection details', () => {
  const error = Object.assign(new Error('private connection details'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
  assert.deepEqual(safeErrorDetails(error), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
});

test('outside Render the system certificate and hostname checks stay enabled', () => {
  const { ssl } = databaseOptions(url + '?sslmode=no-verify', {});
  assert.equal(ssl.rejectUnauthorized, true);
  assert.equal(ssl.checkServerIdentity, undefined);
  assert.equal(ssl.ca, undefined);
});
