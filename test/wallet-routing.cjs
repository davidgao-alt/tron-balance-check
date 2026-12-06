const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { queryRoutes } = require("../dist/query-routes");
const { datasets } = require("../dist/public-tables");
const { configureWebSecurity } = require("../dist/web-security");

test("SR and Wallet select their own pool, schema and allowed tables for JSON and CSV", async t => {
  const app = express();
  configureWebSecurity(app);
  function poolFor(tables) {
    return {
      async query(_sql, [names]) {
        assert.equal(names, tables);
        return { rows: names.map(table_name => ({ table_name })) };
      },
      async connect() { throw new Error("Test query reached the database"); },
    };
  }
  app.use("/api", queryRoutes(poolFor(datasets.sr), datasets.sr));
  app.use("/api/wallet", queryRoutes(poolFor(datasets.wallet), datasets.wallet));
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", err => err ? reject(err) : resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  for (const [prefix, tables, forbidden] of [
    ["/api", datasets.sr, "wallet_tokens"],
    ["/api/wallet", datasets.wallet, "sr_snapshots"],
  ]) {
    const { rows } = await (await fetch(base + prefix + "/schema")).json();
    assert.deepEqual(rows.map(r => r.table_name), tables);
    for (const suffix of ["/sql", "/sql-csv"]) {
      const response = await fetch(base + prefix + suffix, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sql: "SELECT * FROM " + forbidden }),
      });
      assert.equal(response.status, 403);
      assert.match((await response.json()).error, /published tables/);
    }
  }
});
