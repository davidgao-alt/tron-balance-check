const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateDashboardSql, webTables } = require("../dist/dashboard-sql");

const sr = webTables("tronscan-sr-metrics.onrender.com");
const wallet = webTables("troninc-wallet-event-query.onrender.com");
const mstr = webTables("mstr-sharplink-snapshot.onrender.com");

test("published queries support Wallet joins, HKT windows, aggregates and nested JSON", async () => {
  for (const [tables, sql] of [
    [wallet, "SELECT s.id, t.token_abbr FROM wallet_snapshots s JOIN wallet_tokens t ON t.snapshot_id = s.id WHERE t.is_trx OR t.is_strx ORDER BY s.captured_at DESC LIMIT 2;"],
    [sr, "SELECT timestamputc AT TIME ZONE 'Asia/Hong_Kong' AS timestamphkt FROM sr_snapshots WHERE (timestamputc AT TIME ZONE 'Asia/Hong_Kong')::time >= TIME '07:00' ORDER BY id DESC LIMIT 1"],
    [sr, "SELECT a->>'token_abbr', CASE a->>'type' WHEN '0' THEN 'TRX' ELSE 'token' END FROM (SELECT assets FROM troninc_revenue_snapshots ORDER BY id DESC LIMIT 1) s, jsonb_array_elements(s.assets) a ORDER BY (a->>'value_usd')::numeric DESC NULLS LAST"],
    [wallet, "SELECT id FROM public.cmc_usdt_supply_snapshots WHERE inserted_at < TIMESTAMPTZ '2026-12-01 00:00:00+00' + INTERVAL '24 hours'"],
    [mstr, "WITH recent AS (SELECT id, mnav FROM mstr_snapshots WHERE mnav BETWEEN 0 AND 10) SELECT count(*), round(avg(mnav)::numeric, 2) FROM recent"],
    [sr, "SELECT DISTINCT name, rank() OVER (ORDER BY realtimevotes DESC) FROM sr_snapshots"],
  ]) await validateDashboardSql(sql, tables);
});

test("only approved relations, functions, types and read-only syntax are accepted at every level", async () => {
  for (const sql of [
    "SELECT * FROM internal_notes", "SELECT * FROM pg_catalog.pg_tables",
    "SELECT * FROM wallet_tokens", "SELECT * FROM other.sr_snapshots",
    "SELECT 1 WHERE EXISTS (SELECT 1 FROM internal_notes)",
    "WITH x AS (SELECT * FROM internal_notes) SELECT * FROM x",
    "SELECT internal_only(name) FROM sr_snapshots", "SELECT id::private_type FROM sr_snapshots",
    "SELECT id FROM sr_snapshots UNION SELECT id FROM internal_notes",
    "SELECT * INTO new_table FROM sr_snapshots", "SELECT * FROM sr_snapshots FOR UPDATE",
    "SELECT 1; SELECT 2", "SELECT * FROM sr_snapshots ORDER BY id USING OPERATOR(other.<)",
  ]) await assert.rejects(validateDashboardSql(sql, sr), { status: 403 }, sql);
});
