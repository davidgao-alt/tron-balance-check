const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { ownerAuthorized, manualRefreshHandler, runManualRefresh } = require("../dist/mstr-refresh");
const snapshots = require("../dist/insert-mstr-sharplink");

test("only the owner's bearer password passes verification", async () => {
  const password = randomBytes(32).toString("base64url");
  const digest = createHash("sha256").update(password).digest("hex");
  assert.equal(ownerAuthorized("Bearer " + password, digest), true);
  assert.equal(ownerAuthorized("Bearer " + password, ""), false);
  for (const header of [undefined, password, "Bearer " + digest, "Bearer " + randomBytes(32).toString("base64url")]) {
    const res = { set() {}, status(code) { this.code = code; return this; }, json() {} };
    await manualRefreshHandler({ connect() { assert.fail("unauthorized database access"); } }, digest)(
      { get() { return header; } }, res
    );
    assert.equal(res.code, 401);
  }
});

// Model the shared lock and persistent cooldown across separate Web connections.
function refreshPool() {
  let locked = false;
  let recent = false;
  return { async connect() {
    let ownsLock = false;
    return {
      async query(sql, params) {
        if (sql === "BEGIN") return;
        if (sql.startsWith("LOCK TABLE")) {
          assert.match(sql, /SHARE UPDATE EXCLUSIVE MODE NOWAIT/);
          if (locked) throw Object.assign(Error("busy"), { code: "55P03" });
          ownsLock = locked = true;
          return;
        }
        assert.ok(locked, "collection needs an active guard");
        if (sql.startsWith("INSERT INTO public.mstr_manual_refresh")) {
          assert.match(sql, /ON CONFLICT[\s\S]*interval '60 seconds'/);
          const rowCount = recent ? 0 : 1;
          recent = true;
          return { rowCount };
        }
        if (sql.startsWith("UPDATE public.mstr_manual_refresh")) return { rowCount: 1 };
        assert.match(sql, /SELECT id, timestamp_utc, [a-z_0-9, ]+ FROM (mstr|sharplink)_snapshots WHERE id = \$1/);
        return { rows: [{ id: params[0] }] };
      },
      release(destroy) {
        if (ownsLock) {
          assert.equal(destroy, true);
          locked = false;
        }
      },
    };
  } };
}

test("simultaneous requests and immediate retries perform a single collection", async (t) => {
  const pool = refreshPool();
  let started, finish;
  const entered = new Promise(resolve => { started = resolve; });
  const collecting = new Promise(resolve => { finish = resolve; });
  const write = t.mock.method(snapshots, "insertMstrSharplinkToDB", async () => {
    started();
    await collecting;
    return { mstrId: 17, sharplinkId: 19 };
  });
  const first = runManualRefresh(pool);
  await entered;
  assert.deepEqual(await runManualRefresh(pool), { outcome: "running" });
  finish();
  const saved = await first;
  assert.equal(saved.outcome, "inserted");
  assert.deepEqual([saved.mstr.id, saved.sharplink.id], [17, 19]);
  assert.deepEqual(await runManualRefresh(pool), { outcome: "recent" });
  assert.equal(write.mock.callCount(), 1);
});

test("a failed collection releases the lock and still protects partial writes from an immediate retry", async (t) => {
  const pool = refreshPool();
  const write = t.mock.method(snapshots, "insertMstrSharplinkToDB", async () => { throw Error("upstream"); });
  await assert.rejects(runManualRefresh(pool), /upstream/);
  assert.deepEqual(await runManualRefresh(pool), { outcome: "recent" });
  assert.equal(write.mock.callCount(), 1);
});
