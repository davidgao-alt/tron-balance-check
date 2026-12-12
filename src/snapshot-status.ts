import { Pool } from "pg";
import { safeErrorDetails } from "./upstream-error";

const HOUR = 3600000;
const WEEK = HOUR * 24 * 7;
const GRACE = HOUR / 4;
type Readers = Record<"sr" | "wallet" | "mstr", Pool | null>;
type Schedule = { db: keyof Readers; table: string; time: string; hours: number; minute?: number; where?: string };

// Separate schedules even where a collector or physical database is shared.
// Only published views and constant column names are used. No request-supplied SQL.
export const feeds: Record<string, Schedule> = {
  sr: { db: "sr", table: "sr_snapshots", time: "timestamputc", hours: 2, where: "account_status IS NULL" },
  matrix: { db: "sr", table: "sr_snapshots", time: "timestamputc", hours: 2, where: "account_status IS NOT NULL" },
  revenue: { db: "sr", table: "troninc_revenue_snapshots", time: "snapshot_time_utc", hours: 2 },
  he: { db: "sr", table: "he_vote_snapshots", time: "snapshot_time_utc", hours: 6, minute: 2 },
  wallet: { db: "wallet", table: "wallet_snapshots", time: "captured_at", hours: 1 },
  usdt: { db: "wallet", table: "cmc_usdt_supply_snapshots", time: "inserted_at", hours: 24, minute: 2, where: "cmc_id = 825" },
  mstr: { db: "mstr", table: "mstr_snapshots", time: "timestamp_utc", hours: 1 },
  sharplink: { db: "mstr", table: "sharplink_snapshots", time: "timestamp_utc", hours: 1 },
};

export function summarizeSlots(feed: Schedule, times: number[], now: number) {
  const step = feed.hours * HOUR;
  const offset = (feed.minute || 0) * 60000;
  const slot = (ms: number) => Math.floor((ms - offset) / step) * step + offset;
  const valid = times.filter(t => Number.isFinite(t) && t <= now);
  const seen = new Set(valid.map(slot));
  const latest = valid.length ? Math.max(...valid) : null;
  const due = slot(now - GRACE);
  const missing: number[] = [];
  for (let start = due; start > due - WEEK; start -= step) {
    if (!seen.has(start)) missing.push(start);
  }
  const state = latest === null || latest < due - step ? "stale" : latest < due ? "late" : "ok";
  return { latest, missing, state, due, hours: feed.hours };
}

export function statusMonitor(readers: Readers) {
  let pending: Promise<unknown> | undefined;
  const previous = new Map<string, string>();

  async function collect() {
    const results: Record<string, unknown> = {};
    // One bounded query at a time per pool, leaving connections for public SQL.
    await Promise.all(Object.entries(readers).map(async ([db, pool]) => {
      if (!pool) return;
      for (const [key, feed] of Object.entries(feeds)) {
        if (db !== feed.db) continue;
        const { table, time, where } = feed;
        try {
          // Include the last sample even after a week-long outage.
          const source = `FROM dashboard_read.${table} WHERE (${where || "TRUE"}) AND ${time} <= NOW()`;
          const { rows } = await pool.query(`
            SELECT MAX(${time}) AS stamp ${source} AND ${time} >= NOW() - INTERVAL '9 days'
              GROUP BY date_bin(INTERVAL '${feed.hours} hours', ${time}, TIMESTAMPTZ '2000-01-01 00:0${feed.minute || 0}:00+00')
            UNION ALL (SELECT ${time} AS stamp ${source} ORDER BY ${time} DESC LIMIT 1)`);
          const result = summarizeSlots(feed, rows.map(r => new Date(r.stamp).getTime()), Date.now());
          results[key] = result;
          const fingerprint = JSON.stringify([result.state, result.missing]);
          if (previous.get(key) !== fingerprint && result.missing.length) {
            console.warn("SNAPSHOT_GAP", { feed: key, state: result.state, count: result.missing.length,
              lastMissingUtc: new Date(result.missing[0]).toISOString() });
          }
          previous.set(key, fingerprint);
        } catch (error) {
          results[key] = { state: "unknown" };
          if (previous.get(key) !== "unknown") console.error("SNAPSHOT_CHECK_FAILED", { feed: key, ...safeErrorDetails(error) });
          previous.set(key, "unknown");
        }
      }
    }));
    return { checkedAt: Date.now(), feeds: results };
  }

  let snapshot: Awaited<ReturnType<typeof collect>>;
  function check() {
    if (!pending) pending = collect().then(data => { snapshot = data; }).finally(() => { pending = undefined; });
    return pending;
  }
  return {
    current: () => snapshot,
    check,
    start() {
      const tick = () => { void check().catch(() => console.error("SNAPSHOT_MONITOR_ERROR")); };
      tick();
      setInterval(tick, 5 * 60000).unref();
    },
  };
}
