// src/server.ts
import express, { Request, Response } from "express";
import { webTables } from "./dashboard-sql";
import { queryRoutes } from "./query-routes";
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

import { statusMonitor } from "./snapshot-status";
import { safeErrorDetails } from "./upstream-error";
import { createPublicPool } from "./public-query";
import { datasets, mstrColumns, sharplinkColumns } from "./public-tables";

const app = express();

// ----------------- Postgres 连接池 -----------------
const DB_URL = process.env.DATABASE_URL;

const publicPool = createPublicPool(DB_URL, process.env.PUBLIC_QUERY_PASSWORD);
const publishedTables = webTables();
const walletPool = publishedTables === datasets.wallet ? publicPool : createPublicPool(
  process.env.WALLET_DATABASE_URL,
  process.env.WALLET_PUBLIC_QUERY_PASSWORD,
  { RENDER: process.env.RENDER, SNAPSHOT_DB_HOST: process.env.WALLET_DB_HOST, SNAPSHOT_DB_CERT: process.env.WALLET_DB_CERT },
);
// The standalone Treasury Web uses its primary database. The unified SR Web
// reads from a separately pinned Treasury endpoint.
const primaryIsTreasury = publishedTables === datasets.mstr ||
  (process.env.RENDER !== "true" && !process.env.MSTR_DATABASE_URL);
const treasuryUrl = primaryIsTreasury ? DB_URL : process.env.MSTR_DATABASE_URL;
const treasuryTls = primaryIsTreasury ? process.env : {
  RENDER: process.env.RENDER,
  SNAPSHOT_DB_HOST: process.env.MSTR_DB_HOST,
  SNAPSHOT_DB_CERT: process.env.MSTR_DB_CERT,
};
// Only these read-only logins may serve custom SQL, including during cutover.
const treasuryUser = process.env.MSTR_PUBLIC_QUERY_USER ?? "public_snapshot_reader";
if (treasuryUser !== "public_snapshot_reader" && treasuryUser !== "mstr_snapshot_reader") {
  throw Error("Invalid Treasury reader");
}
const treasuryReader = primaryIsTreasury ? publicPool :
  createPublicPool(treasuryUrl, process.env.MSTR_PUBLIC_QUERY_PASSWORD, treasuryTls, treasuryUser);
configureWebSecurity(app);


// 静态文件（你现在的 html 在 src/public 下面）
app.use(express.static(path.join(process.cwd(), "src/public")));

// =============== SQL 工具相关 ===============

app.use("/api", queryRoutes(publicPool, publishedTables));
app.use("/api/wallet", queryRoutes(walletPool, datasets.wallet));
app.use("/api/mstr-sharplink", queryRoutes(treasuryReader, datasets.mstr));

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
    if (!walletPool) {
      return res.status(503).json({ error: "Public query service is not configured" });
    }

    const snapRes = await walletPool.query(
      `SELECT id, captured_at, address, total_assets_usd
         FROM wallet_snapshots
        ORDER BY captured_at DESC
        LIMIT 1`
    );

    if (snapRes.rowCount === 0) {
      return res.status(404).json({ error: "No snapshot found" });
    }

    const snapshot = snapRes.rows[0];

    const tokenRes = await walletPool.query(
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
    if (!treasuryReader) {
      return res.status(503).json({ error: "Public query service is not configured" });
    }

    const [mstrRes, sharplinkRes] = await Promise.all([
      treasuryReader.query(
        `SELECT ${mstrColumns}
           FROM mstr_snapshots
          ORDER BY timestamp_utc DESC
          LIMIT 1`
      ),
      treasuryReader.query(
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

// Serving the cached summary never triggers a query or returns connection details.
const monitor = statusMonitor({ sr: publicPool, wallet: walletPool, mstr: treasuryReader });
app.get("/api/snapshot-status", (_req, res) => {
  res.set("Cache-Control", "no-store");
  const summary = monitor.current();
  if (!summary) return res.status(503).json({ error: "Snapshot check pending." });
  return res.json(summary);
});

// ----------------- health -----------------
app.get("/health", (_req: Request, res: Response) => {
  return res.send("ok");
});

const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => {
  if (publishedTables === datasets.sr || process.env.RENDER !== "true") monitor.start();
  console.log(`Server listening on :${PORT}`);
});
