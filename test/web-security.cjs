const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const express = require("express");
const { configureWebSecurity } = require("../dist/web-security");

test("dashboard scripts use same-origin files and have no inline event attributes", () => {
  const dir = join(__dirname, "../src/public");
  for (const file of readdirSync(dir).filter(f => f.endsWith(".html"))) {
    const html = readFileSync(join(dir, file), "utf8");
    assert.doesNotMatch(html, /<script\s*>|\s+on\w+\s*=/i);
    for (const [, src] of html.matchAll(/<script[^>]* src="([^"]+)"/g)) {
      assert.match(src, /^assets\/[a-z0-9-]+\.js$/);
      assert.ok(readFileSync(join(dir, src)).length);
    }
  }
});

test("Wallet grants browser access to the SR SQL routes and sets dashboard response headers", async t => {
  t.mock.method(console, "info", () => {});
  const saved = process.env.RENDER_EXTERNAL_HOSTNAME;
  process.env.RENDER_EXTERNAL_HOSTNAME = "troninc-wallet-event-query.onrender.com";
  const app = express();
  try { configureWebSecurity(app); } finally {
    if (saved) process.env.RENDER_EXTERNAL_HOSTNAME=saved; else delete process.env.RENDER_EXTERNAL_HOSTNAME;
  }
  app.post(["/api/sql","/api/sql-csv","/api/mstr-sharplink/sql"], (_req,res) => res.sendStatus(200));
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", err => err ? reject(err) : resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin="https://tronscan-sr-metrics.onrender.com";
  const base="http://127.0.0.1:"+server.address().port;
  const warn = t.mock.method(console, "warn", () => {});
  for (const [body, status] of [['{"sql": "private-fixture"', 400], [JSON.stringify({sql: 'private-fixture'.repeat(10000)}), 413]]) {
    const rejected = await fetch(base + '/api/sql?unused=private-fixture', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body
    });
    assert.equal(rejected.status, status);
    const error = await rejected.json();
    assert.match(error.requestId, /^[a-f0-9-]{36}$/);
    assert.doesNotMatch(JSON.stringify(error), /private-fixture/);
    assert.deepEqual(warn.mock.calls.at(-1).arguments, ['JSON request rejected', {
      route: '/api/sql', status, requestId: error.requestId
    }]);
  }
  for (const route of ["/api/sql","/api/sql-csv"]) {
    const r=await fetch(base+route,{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"POST"}});
    assert.equal(r.status,204);
    assert.equal(r.headers.get("Access-Control-Allow-Origin"),origin);
    assert.equal(r.headers.get("X-Frame-Options"),"DENY");
    assert.match(r.headers.get("Content-Security-Policy"),/script-src 'self'/);
  }
  const other=await fetch(base+"/api/sql",{method:"POST",headers:{Origin:"https://example.org"}});
  assert.equal(other.headers.get("Access-Control-Allow-Origin"),null);
  const treasurySql=await fetch(base+"/api/mstr-sharplink/sql",{method:"POST",headers:{Origin:origin}});
  assert.equal(treasurySql.headers.get("Access-Control-Allow-Origin"),null);
});
