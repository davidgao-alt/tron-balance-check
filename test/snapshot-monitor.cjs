const { test } = require("node:test");
const assert = require("node:assert/strict");
const { X509Certificate } = require("node:crypto");
const { rootCertificates } = require("node:tls");
const { feeds, summarizeSlots, statusMonitor } = require("../dist/snapshot-status");
const { retryRead } = require("../dist/retry-read");
const { rotate } = require("../sql/rotate-pin.cjs");
const { databaseOptions } = require("../sql/postgres.cjs");
const { collectEvents } = require("../dist/lib");

const hour = 3600000;
const midnight = Date.UTC(2026, 11, 12);
const minute = 60000;
test("grace follows UTC schedules, including the two-minute offset and duplicate manual runs", () => {
  const samples = [midnight - 23*hour, midnight - 22*hour, midnight - 71*hour];
  const before = summarizeSlots(feeds.usdt, samples, midnight + 16*minute);
  assert.equal(before.state, "ok");
  assert.equal(before.missing.length, 5);
  const after = summarizeSlots(feeds.usdt, samples, midnight + 17*minute);
  assert.equal(after.state, "late");
  assert.equal(after.missing[0], midnight + 2*minute);
  assert.equal(after.missing[1], midnight - 48*hour + 2*minute);
  assert.equal(summarizeSlots(feeds.he, [], midnight).missing.length, 28);
  assert.equal(summarizeSlots(feeds.wallet, [midnight+hour], midnight).state, "stale");
  assert.equal(summarizeSlots(feeds.sr, [midnight-5*hour], midnight+hour).state, "stale");
  const good = summarizeSlots(feeds.sr, [midnight + minute, midnight - 4*hour], midnight + hour);
  assert.equal(good.state, "ok");
  assert.equal(good.missing[0], midnight - 2*hour);
});

test("checks coalesce, do not expose database errors and isolate an unavailable feed", async t => {
  const logging = t.mock.method(console, "error", () => {});
  t.mock.method(console, "warn", () => {});
  let count = 0;
  const reader = { query: async text => {
    count++;
    assert.match(text, /FROM dashboard_read\./);
    if (text.includes("sharplink_snapshots")) throw Object.assign(Error("private value"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" });
    return { rows: [{ stamp: new Date(Date.now()-1000) }] };
  } };
  const monitor = statusMonitor({sr:reader, wallet:reader, mstr:reader});
  await Promise.all([monitor.check(),monitor.check()]);
  assert.equal(count, 8);
  const summary = monitor.current();
  assert.equal(summary.feeds.sharplink.state, "unknown");
  assert.equal(summary.feeds.mstr.state, "ok");
  assert.equal(summary.feeds.wallet.state, "ok");
  assert.doesNotMatch(JSON.stringify(summary), /private value|SELF_SIGNED/);
  assert.match(JSON.stringify(logging.mock.calls[0].arguments), /SELF_SIGNED/);
});

test("only verified matching certificates can overlap or replace a pin", () => {
  const [old, next] = rootCertificates.map(pem=>new X509Certificate(pem))
    .filter(c => Date.parse(c.validTo) > Date.now() && Date.parse(c.validFrom) < Date.now() && c.verify(c.publicKey));
  const host = "dpg-test-a";
  const env = { RENDER:"true", SNAPSHOT_DB_HOST:host, SNAPSHOT_DB_CERT:old.raw.toString("base64") };
  const stage = (e, only=false) => rotate(e, "SNAPSHOT_DB_CERT",host,next.fingerprint256,next.raw,only);
  assert.throws(()=>stage(env,true));
  assert.throws(()=>rotate(env,"SNAPSHOT_DB_CERT","dpg-other-a",next.fingerprint256,next.raw));
  assert.throws(()=>rotate(env,"SNAPSHOT_DB_CERT",host,old.fingerprint256,next.raw));
  const overlap = {...env, SNAPSHOT_DB_CERT:stage(env)};
  const options = e=>databaseOptions("postgres://"+host+"/db",e).ssl;
  for (const cert of [old,next]) assert.equal(options(overlap).checkServerIdentity(host,cert), undefined);
  const retired = options({...env, SNAPSHOT_DB_CERT:stage(overlap,true)});
  assert.equal(retired.rejectUnauthorized,true);
  assert.equal(retired.checkServerIdentity(host,old).code,"DB_TLS_PIN_MISMATCH");
  assert.equal(retired.checkServerIdentity(host,next),undefined);
});

test("only provider reads retry, permanent errors and lengthy Retry-After fail immediately", async t => {
  t.mock.method(console, "warn", () => {});
  let reads = 0, writes = 0;
  const read = async () => {
    if (++reads === 1) throw {code:"ECONNRESET"};
    if (reads === 2) throw {response:{status:503}};
    return 42;
  };
  if (await retryRead(read) === 42) writes++;
  assert.equal(reads,3);
  assert.equal(writes,1);
  for (const failure of [{code:"CERT_HAS_EXPIRED"}, {code:"PROVIDER_RESPONSE_TOO_LARGE"},
    {response:{status:403}}, {response:{status:429,headers:{"retry-after":"120"}}}]) {
    reads = 0;
    await assert.rejects(retryRead(async()=>{ reads++; throw failure; }));
    assert.equal(reads,1);
  }
  const controller = new AbortController();
  const pending = retryRead(async()=>{throw {response:{status:429}}},controller.signal);
  controller.abort();
  await assert.rejects(pending,{name:"AbortError"});
});

test("Top 5 includes the first millisecond of the window and excludes the UTC cut-off", async () => {
  const result = await collectEvents(midnight, 1, new AbortController().signal, async (_,params)=>{
    assert.equal(params.max_timestamp, midnight-1);
    return {data:[midnight-hour, midnight-1, midnight, midnight-hour-1].map(block_timestamp=>({block_timestamp,event_name:"Deposit"}))};
  });
  assert.deepEqual(result.map(e=>e.block_timestamp),[midnight-1,midnight-hour]);
});
