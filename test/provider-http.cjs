const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { test } = require('node:test');
const { createProviderHttp, providerHttp, readProviderJson } = require('../dist/provider-http');
const { gzipSync } = require('node:zlib');

test('native and Axios readers enforce limits on decoded JSON bytes', async t => {
  const body = JSON.stringify({ label: 'sample'.repeat(100) });
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Type': 'application/json' });
    res.end(gzipSync(body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const url = 'http://127.0.0.1:' + server.address().port;
  const http = createProviderHttp(url);
  for (const read of [async limit => readProviderJson(await fetch(url), url, limit),
    async limit => (await http.get('/', { maxContentLength: limit })).data]) {
    assert.deepEqual(await read(Buffer.byteLength(body)), JSON.parse(body));
    await assert.rejects(read(Buffer.byteLength(body) - 1), { code: 'PROVIDER_RESPONSE_TOO_LARGE' });
  }
});

test('wallet cron logs a safe provider failure and still exits with an error', () => {
  const { status, stderr, stdout } = spawnSync(process.execPath, ['-e', `
    const { providerHttp } = require('./dist/provider-http');
    providerHttp.get = async () => {
      throw Object.assign(new Error('fixture-message'), {
        code: 'ERR_BAD_RESPONSE',
        config: { url: 'fixture-url', headers: { key: 'fixture-key' } },
        response: { status: 503, data: 'fixture-body' }
      });
    };
    require('./dist/snapshot');
  `], {
    cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 5000,
    env: { DATABASE_URL: 'postgres://localhost/unit', TRONGRID_API_KEY: 'test', CMC_API_KEY: 'test' }
  });
  assert.equal(status, 1);
  assert.match(stderr, /Wallet snapshot failed/);
  assert.match(stderr, /503/);
  assert.match(stderr, /ERR_BAD_RESPONSE/);
  assert.doesNotMatch(stdout + stderr, /fixture-/);
});

test('collector and TronWeb transports stop at the original provider', async t => {
  let redirected = 0;
  const server = createServer((req, res) => {
    if (req.url === '/next') redirected++;
    res.writeHead(req.url === '/next' ? 200 : 307, { Location: '/next' });
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const http of [providerHttp, createProviderHttp(base, { 'X-Test-Provider': 'test' })]) {
    await assert.rejects(http.get(base + '/start'), err => err.response?.status === 307);
  }
  assert.equal(redirected, 0);
});
