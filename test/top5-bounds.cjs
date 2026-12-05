const assert = require("node:assert/strict");
const test = require("node:test");
const { collectEvents, Top5Incomplete, fetchDWBefore } = require("../dist/lib");
const time = Date.UTC(2026, 10, 28);
const signal = new AbortController().signal;
const event = { block_timestamp: time - 1, event_name: "Withdraw" };

test("Top 5 preserves complete short ranges and bounds repeated or unending pagination", async () => {
  assert.deepEqual(await collectEvents(time, 48, signal, async () => ({data:[event]})), [event]);
  for (const repeat of [true, false]) {
    let calls = 0;
    await assert.rejects(collectEvents(time, 48, signal, async () => {
      calls++; return {data:[], meta:{fingerprint:repeat ? "same" : String(calls)}};
    }), Top5Incomplete);
    assert.equal(calls, repeat ? 2 : 12);
  }
});
test("concurrent identical requests share an upstream operation and release it on completion", async t => {
  let proceed;
  const reply = new Promise(r => {proceed=r});
  const request=t.mock.method(globalThis,"fetch",async () => { await reply; return Response.json({data:[event]}); });
  const first=fetchDWBefore(time,48);
  assert.equal(first,fetchDWBefore(time,48));
  proceed();
  await first;
  assert.equal(request.mock.callCount(),1);
  await fetchDWBefore(time,48);
  assert.equal(request.mock.callCount(),2);
});
