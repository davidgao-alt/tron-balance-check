const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomBytes, X509Certificate } = require("node:crypto");
const { rootCertificates } = require("node:tls");
const express = require("express");
const { Pool } = require("pg");
const { datasets } = require("../dist/public-tables");
const publicQuery = require("../dist/public-query");

test("Treasury serves snapshots and exports through its reader and has no manual write route", async t => {
  const token = randomBytes(32).toString("base64url");
  const cert = new X509Certificate(rootCertificates[0]).raw.toString("base64");
  Object.assign(process.env, {
    RENDER: "true",
    RENDER_EXTERNAL_HOSTNAME: "tronscan-sr-metrics.onrender.com",
    DATABASE_URL: "postgres://dpg-sr-a/sr", SNAPSHOT_DB_HOST: "dpg-sr-a",
    SNAPSHOT_DB_CERT: cert, PUBLIC_QUERY_PASSWORD: "fixture-sr",
    MSTR_DATABASE_URL: "postgres://dpg-sr-a/treasury", MSTR_DB_HOST: "dpg-sr-a",
    MSTR_DB_CERT: cert, MSTR_PUBLIC_QUERY_USER: "mstr_snapshot_reader", MSTR_PUBLIC_QUERY_PASSWORD: "fixture-reader",
    MSTR_REFRESH_DB_PASSWORD: "fixture-writer",
    MSTR_REFRESH_PASSWORD_SHA256: createHash("sha256").update(token).digest("hex"),
  });
  let app;
  t.mock.method(express.application, "listen", function () { app = this; });
  const reads = [];
  const read = pool => {
    assert.equal(pool.options.host, "dpg-sr-a");
    assert.equal(pool.options.database, "treasury");
    assert.equal(pool.options.user, "mstr_snapshot_reader");
    assert.equal(pool.options.password, "fixture-reader");
    reads.push(pool);
  };
  t.mock.method(Pool.prototype, "query", async function (_sql, params) {
    read(this);
    if (params) assert.equal(params[0], datasets.mstr);
    return { rows: [{ id: 17 }] };
  });
  t.mock.method(publicQuery, "runPublicQuery", async (pool, sql, format, signal, tables) => {
    read(pool);
    assert.equal(tables, datasets.mstr);
    const { validateDashboardSql } = require("../dist/dashboard-sql");
    await validateDashboardSql(sql, tables);
    return format === "csv" ? "id\r\n17" : '{"rows":[{"id":17}]}';
  });
  require("../dist/server");
  const server = require("node:http").createServer(app);
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port + "/api/mstr-sharplink";
  const post = (suffix, sql) => fetch(base + suffix, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sql }),
  });
  assert.equal((await fetch(base + "/latest")).status, 200);
  assert.equal((await fetch(base + "/schema")).status, 200);
  assert.equal((await (await post("/sql", "SELECT id FROM mstr_snapshots")).json()).rows[0].id, 17);
  const csv = await post("/sql-csv", "SELECT id FROM sharplink_snapshots");
  assert.match(csv.headers.get("content-disposition"), /attachment/);
  assert.equal(await csv.text(), "id\r\n17");
  assert.equal((await post("/sql", "SELECT id FROM sr_snapshots")).status, 403);
  assert.equal((await post("/sql", "SELECT id FROM wallet_tokens")).status, 403);
  const readsBeforeRefresh = reads.length;
  for (const headers of [{}, { Authorization: "Bearer " + token }]) {
    assert.equal((await fetch(base + "/refresh", { method: "POST", headers })).status, 404);
  }
  assert.equal(reads.length, readsBeforeRefresh);
  const page = await fetch(new URL("/mstr-sharplink-view.html", base));
  assert.equal(page.status, 200);
  assert.doesNotMatch(await page.text(), /refresh-btn|owner-dialog|type="password"/i);
  assert.equal(new Set(reads).size, 1);
});
