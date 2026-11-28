import { Client } from "pg";
import { publicColumns } from "./public-tables";

const datasets = {
  sr: ["sr_snapshots", "he_vote_snapshots", "troninc_revenue_snapshots"],
  wallet: ["wallet_snapshots", "wallet_tokens", "cmc_usdt_supply_snapshots"],
  mstr: ["mstr_snapshots", "sharplink_snapshots"],
};
const reader = "public_snapshot_reader";
const walletKeys = [
  "snapshotTimeUtc", "snapshotTimeHkt", "address", "trxAvailable", "trxStaked", "trxStakedEnergy",
  "trxStakedBandwidth", "trxDelegatedOut", "trxUnstaking", "trxWithdrawable", "trxTotal",
  "energyLimit", "energyUsed", "energyAvailable", "bandwidthLimit", "bandwidthUsed",
  "bandwidthAvailable", "votePower", "votesUsed", "claimableRewardTrx", "strxBalance",
  "trxPriceUsd", "totalAssetsUsd",
];
const assetKeys = ["token_id", "token_name", "token_abbr", "token_type", "token_decimal", "balance", "price_usd", "value_usd"];
const voteKeys = ["sr_address", "sr_name", "votes"];

function jsonObject(source: string, keys: string[]) {
  const keysSql = keys.map(key => `'${key}'`).join(", ");
  return `(SELECT coalesce(jsonb_object_agg(k, ${source} -> k), '{}'::jsonb)
           FROM unnest(ARRAY[${keysSql}]) AS keys(k) WHERE jsonb_typeof(${source} -> k) IN ('string','number','boolean','null'))`;
}

function jsonList(source: string, keys: string[]) {
  return `CASE WHEN jsonb_typeof(${source}) = 'array' THEN
    (SELECT coalesce(jsonb_agg(${jsonObject("item", keys)} ORDER BY ordinal), '[]'::jsonb)
     FROM jsonb_array_elements(${source}) WITH ORDINALITY AS items(item, ordinal)) END`;
}

function projection(column: string) {
  if (column === "wallet_snapshot") {
    return `CASE WHEN jsonb_typeof(wallet_snapshot) = 'object' THEN
      ${jsonObject("wallet_snapshot", walletKeys)} || jsonb_build_object(
        'assets', ${jsonList("(wallet_snapshot -> 'assets')", assetKeys)},
        'votes', ${jsonList("(wallet_snapshot -> 'votes')", voteKeys)}) END AS wallet_snapshot`;
  }
  if (column === "assets") return `${jsonList(column, assetKeys)} AS assets`;
  if (column === "votes") return `${jsonList(column, voteKeys)} AS votes`;
  return column;
}

export async function applyPublicAccess(client: Client, database: keyof typeof datasets) {
  const tables = datasets[database];
  if (!tables) throw Error("Expected sr, wallet or mstr");
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL search_path = pg_catalog, public");
    await client.query("CREATE SCHEMA IF NOT EXISTS dashboard_read");
    await client.query(`REVOKE ALL ON SCHEMA dashboard_read FROM PUBLIC, ${reader}`);
    await client.query(`GRANT USAGE ON SCHEMA dashboard_read TO ${reader}`);
    await client.query(`ALTER DEFAULT PRIVILEGES REVOKE ALL ON TABLES FROM ${reader}`);
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM ${reader}`);
    for (const table of tables) {
      const columns = publicColumns(table);
      const source = `public.${table}`;
      const view = `dashboard_read.${table}`;
      await client.query(`CREATE OR REPLACE VIEW ${view} WITH (security_barrier=true)
        AS SELECT ${columns.map(projection).join(", ")} FROM ${source}`);
      // Column grants preserve schema-qualified queries on published scalar fields.
      // The three JSON projections must only be accessible through their filtered views.
      const direct = columns.filter(c => !["wallet_snapshot", "assets", "votes"].includes(c));
      await client.query(`REVOKE ALL ON ${source} FROM ${reader}`);
      await client.query(`GRANT SELECT (${direct.join(", ")}) ON ${source} TO ${reader}`);
      await client.query(`REVOKE ALL ON ${view} FROM PUBLIC, ${reader}`);
      await client.query(`GRANT SELECT ON ${view} TO ${reader}`);
      const forbidden = await client.query(
        `SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped
           AND NOT (attname=ANY($2::text[])) AND has_column_privilege($3,attrelid,attnum,'SELECT')`,
        [source, direct, reader]
      );
      if (forbidden.rowCount) throw Error(`Unexpected inherited column access on ${source}`);
    }
    if (database === "sr" && (await client.query("SELECT to_regclass('public.kelp_rseth_supply_snapshots') AS retired")).rows[0].retired) {
      await client.query(`REVOKE ALL ON public.kelp_rseth_supply_snapshots FROM ${reader}`);
    }
    const outside = await client.query(
      `SELECT relname FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
       WHERE n.nspname IN ('public','dashboard_read') AND relkind IN ('r','p','v','m','f')
         AND NOT (relname=ANY($1::text[])) AND has_any_column_privilege($2,c.oid,'SELECT')`, [tables, reader]
    );
    if (outside.rowCount) throw Error("Unexpected readable relation outside the published datasets");
    const dbName = (await client.query("SELECT quote_ident(current_database()) AS name")).rows[0].name;
    await client.query(`ALTER ROLE ${reader} IN DATABASE ${dbName} SET search_path = dashboard_read, public`);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}

if (require.main === module) {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  const target = process.argv[2] as keyof typeof datasets;
  (async () => {
    if (!process.env.DATABASE_URL || !Object.prototype.hasOwnProperty.call(datasets, target)) throw Error("Expected DATABASE_URL and sr, wallet or mstr");
    await client.connect();
    try { await applyPublicAccess(client, target); } finally { await client.end(); }
    console.log("Published read access applied:", target);
  })().catch(err => { console.error("Public access migration failed:", err.code || err.name); process.exitCode = 1; });
}
