import { mstrColumns, sharplinkColumns } from "./public-tables";
import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import type { Pool } from "pg";
import { insertMstrSharplinkToDB } from "./insert-mstr-sharplink";

export function ownerAuthorized(authorization: string | undefined, digest: string): boolean {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? "");
  if (!match || !/^[a-f0-9]{64}$/.test(digest)) return false;
  return timingSafeEqual(createHash("sha256").update(match[1]).digest(), Buffer.from(digest, "hex"));
}

export async function prepareManualRefresh(pool: Pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS public.mstr_manual_refresh (
    singleton boolean PRIMARY KEY CHECK (singleton),
    attempted_at timestamptz NOT NULL
  )`);
}

export async function runManualRefresh(pool: Pool) {
  const guard = await pool.connect();
  try {
    await guard.query("BEGIN");
    try {
      // Other refreshes cannot take this lock. A separate writer can still update
      // the cooldown and commit each provider's snapshot independently.
      await guard.query("LOCK TABLE public.mstr_manual_refresh IN SHARE UPDATE EXCLUSIVE MODE NOWAIT");
    } catch (err) {
      if (err.code === "55P03") return { outcome: "running" as const };
      throw err;
    }
    return await collectUnlessRecent(pool);
  } finally {
    // Discard the lock-only transaction, including after a disconnected client.
    guard.release(true);
  }
}

async function collectUnlessRecent(pool: Pool) {
  const client = await pool.connect();
  try {
    const claim = await client.query(`INSERT INTO public.mstr_manual_refresh (singleton, attempted_at)
      VALUES (true, clock_timestamp())
      ON CONFLICT (singleton) DO UPDATE SET attempted_at = EXCLUDED.attempted_at
      WHERE mstr_manual_refresh.attempted_at <= clock_timestamp() - interval '60 seconds'
      RETURNING singleton`);
    if (!claim.rowCount) return { outcome: "recent" as const };

    try {
      const inserted = await insertMstrSharplinkToDB(client);
      const mstr = await client.query(`SELECT ${mstrColumns} FROM mstr_snapshots WHERE id = $1`, [inserted.mstrId]);
      const sharplink = await client.query(`SELECT ${sharplinkColumns} FROM sharplink_snapshots WHERE id = $1`, [inserted.sharplinkId]);
      return { outcome: "inserted" as const, inserted, mstr: mstr.rows[0], sharplink: sharplink.rows[0] };
    } finally {
      // Count the cooldown from completion, including slow or partially failed attempts.
      await client.query("UPDATE public.mstr_manual_refresh SET attempted_at = clock_timestamp() WHERE singleton");
    }
  } finally {
    client.release();
  }
}

export function manualRefreshHandler(pool: Pool | null, digest: string) {
  return async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    if (!ownerAuthorized(req.get("Authorization"), digest)) {
      return res.status(401).json({ ok: false, error: "A valid owner password is required." });
    }
    if (!pool) return res.status(503).json({ ok: false, error: "Refresh is unavailable." });
    try {
      const result = await runManualRefresh(pool);
      return res.status(result.outcome === "running" ? 202 : 200).json({ ok: true, ...result });
    } catch {
      console.error("MSTR manual refresh failed");
      return res.status(502).json({ ok: false, error: "Refresh failed. Check the latest snapshots before retrying." });
    }
  };
}
