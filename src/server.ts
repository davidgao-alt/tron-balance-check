// src/server.ts
import express, { Request, Response } from "express";
import { validateDashboardSql, webTables } from "./dashboard-sql";
import { configureWebSecurity } from "./web-security";
import path from "path";

import {
  fetchDWBefore,
  Top5Busy, Top5Incomplete,
  parseAmountsExact,
  toUTC,
  SRTX_INTEGER_OUTPUT,
  trimZeros,
} from "./lib";

import { safeErrorDetails } from "./upstream-error";
import { manualRefreshHandler } from "./mstr-refresh";
import { createLoginPool, createPublicPool, describePublicQueryError, runPublicQuery } from "./public-query";
import { mstrColumns, sharplinkColumns } from "./public-tables";

const app = express();

// ----------------- Postgres 连接池 -----------------
const DB_URL = process.env.DATABASE_URL;

const publicPool = createPublicPool(DB_URL, process.env.PUBLIC_QUERY_PASSWORD);
const refreshPool = createLoginPool(DB_URL, "mstr_refresh_writer", process.env.MSTR_REFRESH_DB_PASSWORD);
configureWebSecurity(app);

app.use(express.json({ inflate: false, limit: "100kb" }));

// 静态文件（你现在的 html 在 src/public 下面）
app.use(express.static(path.join(process.cwd(), "src/public")));

// =============== SQL 工具相关 ===============

const publishedTables = webTables();

app.get("/api/schema", async (_req, res) => {
  if (!publicPool) return res.status(503).json({ error: "Schema unavailable." });
  try {
    const { rows } = await publicPool.query(
      `SELECT c.relname AS table_name, a.attname AS column_name,
              pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type
         FROM pg_catalog.pg_attribute a
         JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'dashboard_read' AND c.relkind = 'v'
          AND c.relname = ANY($1::text[]) AND a.attnum > 0 AND NOT a.attisdropped
          AND pg_catalog.has_column_privilege(c.oid, a.attname, 'SELECT')
        ORDER BY c.relname, a.attnum`, [publishedTables]);
    res.set("Cache-Control", "public, max-age=60").json({ rows });
  } catch {
    res.status(503).json({ error: "Schema unavailable." });
  }
});

function publicQueryError(res: Response, e: { code?: string }, rawSql: string) {
  console.error("Public query failed", e.code);
  const { status, error } = describePublicQueryError(e, rawSql);
  return res.status(status).json({ error });
}

function publicSql(format: "json" | "csv") {
  return async (req: Request, res: Response) => {
    const raw = String((req.method === "GET" ? req.query.sql : req.body?.sql) || "");
    if (!publicPool) return res.status(503).json({ error: "Public query service is not configured" });

    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once("close", abort);
    res.set("Cache-Control", "no-store");
    try {
      await validateDashboardSql(raw, publishedTables);
      const body = await runPublicQuery(publicPool, raw, format, controller.signal);
      if (res.destroyed) return;
      if (format === "csv") res.attachment("query_result.csv");
      return res.type(format).send(body);
    } catch (e) {
      if (!res.destroyed) return publicQueryError(res, e, raw);
    } finally {
      res.off("close", abort);
    }
  };
}

app.post("/api/sql", publicSql("json"));
app.post("/api/sql-csv", publicSql("csv"));
let legacyExports = 0;
app.get("/api/sql-csv", (req, res, next) => {
  legacyExports++;
  if (legacyExports === 1) {
    const timer = setTimeout(() => {
      console.info("Legacy CSV GET count", legacyExports);
      legacyExports = 0;
    }, 60000);
    timer.unref();
  }
  res.set("Cache-Control", "no-store");
  if (process.env.ALLOW_LEGACY_CSV_GET !== "true") {
    return res.set("Allow", "POST").status(405).json({ error: "Use POST /api/sql-csv with SQL in the JSON body." });
  }
  next();
}, publicSql("csv"));

// =============== ① /api/top5 ===============

/**
 * API: GET /api/top5?date=YYYY-MM-DD&lookback=48
 */
app.get("/api/top5", async (req: Request, res: Response) => {
  try {
    const date = String(req.query.date || "");
    const lookback = Number(req.query.lookback || 48);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: "date must be YYYY-MM-DD" });
    }
    if (!(lookback > 0 && lookback <= 168)) {
      return res.status(400).json({ error: "lookback must be 1~168 hours" });
    }

    const targetMs = Date.parse(`${date}T00:00:00.000Z`);
    if (!Number.isFinite(targetMs) || new Date(targetMs).toISOString().slice(0, 10) !== date) {
      return res.status(400).json({ error: "Invalid calendar date." });
    }
    const events = await fetchDWBefore(targetMs, lookback);

    const data = events.map((e: any) => {
      const ts = Number(e.block_timestamp ?? e.timestamp);
      const txid = e.transaction_id || e.transaction || "";
      const { strxExact, trxExact, strxFloor, ratioStr } = parseAmountsExact(e);

      const outSTRX = SRTX_INTEGER_OUTPUT ? strxFloor : trimZeros(strxExact);
      const outTRX = trimZeros(trxExact);

      return {
        time_utc: toUTC(ts),
        type: e.event_name,
        txid,
        TRX: outTRX,
        sTRX: outSTRX,
        ratio: ratioStr,
      };
    });

    return res.json({ date, lookback, count: data.length, data });
  } catch (e: any) {
    if (e instanceof Top5Incomplete) return res.status(504).json({ error: e.message });
    if (e instanceof Top5Busy) return res.status(429).json({ error: e.message });
    console.error("Top 5 TronGrid request failed", safeErrorDetails(e));
    return res.status(502).json({ error: "Top 5 data is temporarily unavailable." });
  }
});

// =============== ② /api/wallet/latest ===============

app.get("/api/wallet/latest", async (_req: Request, res: Response) => {
  try {
    if (!publicPool) {
      return res.status(503).json({ error: "Public query service is not configured" });
    }

    const snapRes = await publicPool.query(
      `SELECT id, captured_at, address, total_assets_usd
         FROM wallet_snapshots
        ORDER BY captured_at DESC
        LIMIT 1`
    );

    if (snapRes.rowCount === 0) {
      return res.status(404).json({ error: "No snapshot found" });
    }

    const snapshot = snapRes.rows[0];

    const tokenRes = await publicPool.query(
      `SELECT token_id,
              token_name,
              token_abbr,
              token_type,
              token_decimal,
              balance,
              amount_usd,
              price_usd,
              usd_ratio,
              is_trx,
              is_strx
         FROM wallet_tokens
        WHERE snapshot_id = $1
        ORDER BY is_strx DESC, is_trx DESC, amount_usd DESC`,
      [snapshot.id]
    );

    return res.json({
      snapshot: {
        id: snapshot.id,
        captured_at: snapshot.captured_at,
        address: snapshot.address,
        total_assets_usd: snapshot.total_assets_usd,
      },
      tokens: tokenRes.rows,
    });
  } catch (err: any) {
    console.error("Wallet latest failed", safeErrorDetails(err));
    return res.status(500).json({ error: "Wallet snapshot unavailable" });
  }
});


app.get("/api/mstr-sharplink/latest", async (_req: Request, res: Response) => {
  try {
    if (!publicPool) {
      return res.status(500).json({ error: "Public query service is not configured" });
    }

    const [mstrRes, sharplinkRes] = await Promise.all([
      publicPool.query(
        `SELECT ${mstrColumns}
           FROM mstr_snapshots
          ORDER BY timestamp_utc DESC
          LIMIT 1`
      ),
      publicPool.query(
        `SELECT ${sharplinkColumns}
           FROM sharplink_snapshots
          ORDER BY timestamp_utc DESC
          LIMIT 1`
      ),
    ]);

    return res.json({
      mstr: mstrRes.rows[0] ?? null,
      sharplink: sharplinkRes.rows[0] ?? null,
    });
  } catch (e: any) {
    console.error("MSTR latest failed", safeErrorDetails(e));
    return res.status(500).json({ error: "Treasury snapshots unavailable" });
  }
});


const ownerDigest = process.env.MSTR_REFRESH_PASSWORD_SHA256;
if (ownerDigest && /^[a-f0-9]{64}$/.test(ownerDigest)) {
  app.post("/api/mstr-sharplink/refresh", manualRefreshHandler(refreshPool, ownerDigest));
}

// =============== SR SNAPSHOT API ===============
app.get("/api/sr/latest", async (_req: Request, res: Response) => {
  try {
    if (!publicPool) {
      return res.status(503).json({ error: "Public query service is not configured" });
    }

    const result = await publicPool.query(`
      SELECT 
        id,
        timestamputc,
        reward,
        reward - LAG(reward) OVER (ORDER BY id) AS delta
      FROM sr_snapshots
      WHERE account_status IS NULL OR account_status = 'SR'
      ORDER BY id DESC
      LIMIT 50
    `);

    return res.json(result.rows);
  } catch (e: any) {
    console.error("SR latest failed", safeErrorDetails(e));
    return res.status(500).json({ error: "SR snapshots unavailable" });
  }
});

// ----------------- health -----------------
app.get("/health", (_req: Request, res: Response) => {
  return res.send("ok");
});

const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => {
  console.log(`Server listening on :${PORT}`);
});
