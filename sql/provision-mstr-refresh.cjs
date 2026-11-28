// Run once with the database administrator URL before replacing the Web service's credentials.
const { Client } = require("pg");
const { randomBytes, pbkdf2Sync, createHash, createHmac } = require("node:crypto");
const schema = require(process.cwd() + "/src/public/assets/sql-schema.js");
const role = "mstr_refresh_writer";

function verifier(password) {
  const salt = randomBytes(16);
  const iterations = 16384;
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const key = label => createHmac("sha256", salted).update(label).digest();
  const stored = createHash("sha256").update(key("Client Key")).digest("base64");
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${stored}:${key("Server Key").toString("base64")}`;
}

async function provision() {
  const url = new URL(process.env.DATABASE_URL);
  const password = process.env.MSTR_REFRESH_DB_PASSWORD || "";
  if (!/^[A-Za-z0-9_-]{43,}$/.test(password)) throw Error("Missing writer credential");
  const client = new Client({ connectionString: url.href, ssl: {
    rejectUnauthorized: !/^dpg-[a-z0-9]+-[a-z]$/.test(url.hostname), minVersion: "TLSv1.2"
  } });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL search_path=pg_catalog,public");
    await client.query("CREATE TABLE IF NOT EXISTS public.mstr_manual_refresh (singleton boolean PRIMARY KEY CHECK (singleton), attempted_at timestamptz NOT NULL)");
    const existing = await client.query("SELECT rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls AS elevated FROM pg_roles WHERE rolname=$1", [role]);
    if (existing.rows[0]?.elevated) throw Error("Unexpected elevated role");
    if (!existing.rowCount) await client.query(`CREATE ROLE ${role} LOGIN`);
    await client.query(`ALTER ROLE ${role} PASSWORD ${client.escapeLiteral(verifier(password))}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await client.query(`GRANT SELECT, INSERT, UPDATE ON public.mstr_manual_refresh TO ${role}`);
    for (const table of ["mstr_snapshots", "sharplink_snapshots"]) {
      const cols = schema[table].map(([c]) => c);
      const insert = cols.filter(c => c !== "id" && c !== "timestamp_utc");
      await client.query(`GRANT SELECT (${cols.join(",")}), INSERT (${insert.join(",")}) ON public.${table} TO ${role}`);
      const result = await client.query("SELECT pg_get_serial_sequence($1,'id') AS seq", ["public." + table]);
      if (result.rows[0].seq) await client.query(`GRANT USAGE ON SEQUENCE ${result.rows[0].seq} TO ${role}`);
    }
    await client.query("COMMIT");
    console.log("Refresh writer provisioned");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { await client.end(); }
}
provision().catch(error => { console.error("Writer migration failed", error.code || error.name); process.exitCode = 1; });
