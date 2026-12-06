import { PublicQueryLimit, validateDashboardSql, webTables } from "./dashboard-sql";
import { databaseOptions } from "../sql/postgres.cjs";
import { Pool, PoolClient, Query, QueryResult } from "pg";
import { Readable } from "node:stream";

const MAX_ROWS = 5000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_CONCURRENT = 4;
let activeQueries = 0;
// pg emits socket errors on the client as well as rejecting the active query.
const onClientError = () => {};

type Format = "json" | "csv";

export { PublicQueryLimit } from "./dashboard-sql";

function capacityError() {
  return new PublicQueryLimit(413, "Result exceeds 5,000 rows or 2 MiB. Select fewer columns or narrow the query.");
}

function csvCell(value: unknown) {
  if (value == null) return "";
  let text = typeof value === "object" ? (value instanceof Date ? value.toISOString() : JSON.stringify(value)) : String(value);
  // PostgreSQL sends numeric and bigint values as strings. Keep ordinary signed
  // numbers numeric, while treating other formula-like cells (including headers) as text.
  if (typeof value === "string" &&
      (/^[\s\x00-\x1f]*[=+@\-＝＋＠－]/u.test(text) || /^[\t\r\n]/.test(text)) &&
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
    text = "'" + text;
  }
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export class PublicResult {
  private readonly parts: string[] = [];
  private bytes = 0;
  private count = 0;
  private fields?: string[];

  constructor(private format: Format) {}

  private append(text: string) {
    this.bytes += Buffer.byteLength(text);
    if (this.bytes > MAX_BYTES) throw capacityError();
    this.parts.push(text);
  }

  private start(fields: { name: string }[]) {
    if (this.fields) return;
    this.fields = fields.map(f => f.name);
    this.append(this.format === "json" ? '{"rows":[' : this.fields.map(csvCell).join(","));
  }

  row(row: Record<string, unknown>, fields: { name: string }[]) {
    this.start(fields);
    if (++this.count > MAX_ROWS) throw capacityError();
    if (this.format === "csv") {
      this.append("\r\n" + this.fields.map(name => csvCell(row[name])).join(","));
    } else {
      this.append((this.count > 1 ? "," : "") + JSON.stringify(row));
    }
  }

  finish(fields: { name: string }[]) {
    this.start(fields);
    if (this.format === "json") {
      this.append('],"rowCount":' + this.count + ',"fields":' + JSON.stringify(this.fields) + '}');
    }
    return this.parts.join("");
  }
}

// Public SQL must authenticate as its own restricted login, including on reconnect.
export function createLoginPool(databaseUrl: string | undefined, user: string, password: string | undefined, env = process.env) {
  if (!databaseUrl || !password) return null;
  const pool = new Pool({
    ...databaseOptions(databaseUrl, env),
    user,
    password,
    max: MAX_CONCURRENT,
    options: user === "public_snapshot_reader" ? "-c client_connection_check_interval=500ms -c search_path=pg_catalog,dashboard_read -c standard_conforming_strings=on" : "-c search_path=pg_catalog,public",
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  pool.on("error", () => console.warn("Public database connection closed"));
  return pool;
}

export function createPublicPool(databaseUrl?: string, password?: string, env = process.env) {
  return createLoginPool(databaseUrl, "public_snapshot_reader", password, env);
}

function readResult(client: PoolClient, sql: string, format: Format, signal: AbortSignal): Promise<string> {
  // node-postgres decodes an entire DataRow before emitting "row". Count decrypted
  // protocol bytes as well, so a single large field cannot fill the Web heap.
  const stream = (client as PoolClient & { connection: { stream: Readable } }).connection.stream;
  const result = new PublicResult(format);
  const config = { text: sql, queryMode: "extended" };
  const query = new Query(config);
  let wireBytes = 0;
  let stopped = false;
  let onData: (chunk: Buffer) => void;
  let onAbort: () => void;
  let timer: ReturnType<typeof setTimeout>;

  return new Promise<string>((resolve, reject) => {
    function stop(error: Error) {
      if (stopped) return;
      stopped = true;
      reject(error);
    }
    onAbort = () => stop(new PublicQueryLimit(499, "Request closed."));
    onData = chunk => {
      wireBytes += chunk.length;
      if (wireBytes > 2 * MAX_BYTES) stop(capacityError());
    };
    stream.prependListener("data", onData);
    signal.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => stop(new PublicQueryLimit(408, "Query exceeded 10 seconds. Narrow the query.")), 10000);
    query.on("error", stop);
    query.on("row", (row, meta) => {
      if (stopped) return;
      try { result.row(row, meta.fields); } catch (error) { stop(error); }
    });
    query.on("end", (meta: QueryResult) => {
      if (stopped) return;
      try { resolve(result.finish(meta.fields)); } catch (error) { stop(error); }
    });
    if (signal.aborted) onAbort();
    else client.query(query);
  }).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    stream.removeListener("data", onData);
  });
}

export async function runPublicQuery(pool: Pool, sql: string, format: Format = "json", signal = new AbortController().signal, tables = webTables()) {
  if (activeQueries >= MAX_CONCURRENT) {
    throw new PublicQueryLimit(429, "Four public queries are already running. Try again shortly.");
  }
  activeQueries++;
  let client: PoolClient;
  try {
    await validateDashboardSql(sql, tables);
    if (signal.aborted) throw new PublicQueryLimit(499, "Request closed.");
    client = await pool.connect();
    client.on("error", onClientError);
    if (signal.aborted) throw new PublicQueryLimit(499, "Request closed.");
    await client.query("BEGIN READ ONLY");
    return await readResult(client, sql, format, signal);
  } finally {
    // Closing a dedicated connection cancels active work and discards session changes.
    if (client) {
      client.release(true);
    }
    activeQueries--;
  }
}

// Postgres error classes that only describe the submitted query: data exceptions (22, e.g. bad
// date literal) and syntax / unknown name / permission errors (42). Their messages are shown so
// people can fix their SQL; anything else (connection, server) stays generic.
const QUERY_ERROR_CLASSES = ["22", "42"];

export function describePublicQueryError(
  e: { code?: string; message?: string; position?: string },
  rawSql = ""
): { status: number; error: string } {
  if (e instanceof PublicQueryLimit) return { status: e.status, error: e.message };
  const code = String(e.code || "");
  if (code === "57014") {
    return { status: 400, error: "Query took too long (over 10 seconds). Add a LIMIT or narrow the WHERE filter." };
  }
  if (!QUERY_ERROR_CLASSES.includes(code.slice(0, 2)) || !e.message) {
    return { status: 400, error: "Public query failed" };
  }

  let error = e.message;
  // position is 1-based in the trimmed SQL that was run; map it back to a line of what was typed.
  const position = Number(e.position);
  if (position > 0) {
    const lead = rawSql.length - rawSql.trimStart().length;
    const line = rawSql.slice(0, lead + position - 1).split("\n").length;
    error += ` (line ${line})`;
  }
  return { status: code === "42501" ? 403 : 400, error };
}
