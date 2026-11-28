const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const source = readFileSync(require.resolve('../src/public/assets/common.js'), 'utf8');

for (const stage of ['headers', 'body']) {
  test(`SQL requests recover when the response stalls at the ${stage}`, async () => {
    let signal;
    const context = {
      window: {},
      document: { readyState: 'loading', addEventListener() {} },
      AbortController, setTimeout, clearTimeout,
      fetch: async (_url, options) => {
        signal = options.signal;
        const stalled = new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        );
        return stage === 'headers' ? stalled : { ok: true, json: () => stalled };
      },
    };
    vm.runInNewContext(source, context);
    const { runSql } = context.window.UI;
    await assert.rejects(runSql('SELECT 1', '', 10), /timed out/i);
    assert.equal(signal.aborted, true);

    const result = { fields: ['n'], rows: [{ n: 1 }] };
    context.fetch = async () => ({ ok: true, json: async () => result });
    assert.deepEqual(await runSql('SELECT 1 AS n'), result);
  });
}
