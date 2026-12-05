const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { test } = require('node:test');
const { createProviderHttp, providerHttp } = require('../dist/provider-http');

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
