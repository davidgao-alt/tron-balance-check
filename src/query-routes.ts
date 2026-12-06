import express, { Request, Response } from "express";
import { Pool } from "pg";
import { describePublicQueryError, runPublicQuery } from "./public-query";

function publicQueryError(res: Response, e: { code?: string }, rawSql: string) {
  console.error("Public query failed", e.code);
  const { status, error } = describePublicQueryError(e, rawSql);
  return res.status(status).json({ error });
}

export function queryRoutes(pool: Pool | null, tables: string[]) {
  const router = express.Router();
  router.get("/schema", async (_req, res) => {
    if (!pool) return res.status(503).json({ error: "Schema unavailable." });
    try {
      const { rows } = await pool.query(
        `SELECT c.relname AS table_name, a.attname AS column_name,
                pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type
           FROM pg_catalog.pg_attribute a
           JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'dashboard_read' AND c.relkind = 'v'
            AND c.relname = ANY($1::text[]) AND a.attnum > 0 AND NOT a.attisdropped
            AND pg_catalog.has_column_privilege(c.oid, a.attname, 'SELECT')
          ORDER BY c.relname, a.attnum`, [tables]);
      res.set("Cache-Control", "public, max-age=60").json({ rows });
    } catch {
      res.status(503).json({ error: "Schema unavailable." });
    }
  });

  function publicSql(format: "json" | "csv") {
    return async (req: Request, res: Response) => {
      const input = req.method === "GET" ? req.query.sql : req.body?.sql;
      const raw = typeof input === "string" ? input : "";
      if (!pool) return res.status(503).json({ error: "Public query service is not configured" });

      const controller = new AbortController();
      const abort = () => controller.abort();
      res.once("close", abort);
      res.set("Cache-Control", "no-store");
      try {
        const body = await runPublicQuery(pool, raw, format, controller.signal, tables);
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

  router.post("/sql", publicSql("json"));
  router.post("/sql-csv", publicSql("csv"));
  let legacyExports = 0;
  router.get("/sql-csv", (req, res, next) => {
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
      return res.set("Allow", "POST").status(405).json({ error: "Use POST with SQL in the JSON body." });
    }
    next();
  }, publicSql("csv"));
  return router;
}
