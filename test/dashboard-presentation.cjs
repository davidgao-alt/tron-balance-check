const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const {readFileSync, readdirSync} = require("node:fs");
const {PublicResult} = require("../dist/public-query");

function helpers(zone = "HKT") {
  const context = {
    document:{readyState:"loading", addEventListener(){}}, window:{},
    localStorage:{getItem:key=>key === "ui:zone" ? zone : null},
  };
  for (const file of ["csv","common"]) vm.runInNewContext(readFileSync("src/public/assets/"+file+".js","utf8"), context);
  return context.window.UI;
}

test("display times can cross midnight without double-converting historical HKT wall clocks", () => {
  for (const zone of ["UTC","HKT"]) {
    const ui = helpers(zone);
    const utc = "2026-12-11T23:45:00.000Z";
    const wall = "2026-12-12T07:45:00.000Z";
    const shown = zone === "HKT" ? "2026-12-12 07:45:00 HKT" : "2026-12-11 23:45:00 UTC";
    assert.equal(ui.cellView("timestamputc",utc).text,shown);
    assert.equal(ui.cellView("snapshot_time_hkt",wall).text,shown);
    assert.equal(ui.cellView("timestamphkt",wall,true).text,"2026-12-12 07:45:00 HKT");
    assert.equal(ui.cellView("timestamputc",utc,true).text,"2026-12-11 23:45:00 UTC");
    assert.equal(ui.cellView("time_utc","2026-12-11 23:45:00").text,shown);
  }
});

test("snapshot badges keep the latest time and current delay without listing past gaps", async () => {
  const badge = { dataset: {} };
  const now = Date.now();
  const feed = { state: "late", latest: now - 7200000, missing: [now - 14400000], hours: 2 };
  vm.runInNewContext(readFileSync("src/public/assets/snapshot-time.js", "utf8"), {
    location: { pathname: "/sr.html", hash: "" },
    window: { addEventListener() {} }, setInterval() {}, AbortSignal,
    document: {
      createElement: () => badge, querySelector: () => null,
      querySelectorAll: () => [badge], addEventListener() {},
    },
    UI: {
      requestJson: async () => ({ feeds: { sr: feed }, checkedAt: now }),
      timeTag: String, ago: () => "2h ago",
    },
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(badge.innerHTML, new RegExp(`Latest ${feed.latest} · 2h ago`));
  assert.match(badge.innerHTML, /Delayed/);
  assert.doesNotMatch(badge.innerHTML, /missing|7d|<details/i);
});

test("both treasury editors select the latest snapshot in today's 07:00–09:00 HKT window", async () => {
  const { validateDashboardSql } = require("../dist/dashboard-sql");
  const { datasets } = require("../dist/public-tables");
  const elements = {};
  vm.runInNewContext(readFileSync("src/public/assets/mstr-sharplink-view.js", "utf8"), {
    document: { getElementById: id => elements[id] ??= {} },
    UI: { run() {} },
  });
  for (const key of ["mstr", "sharplink"]) {
    const { value } = elements[`${key}-sql`];
    await validateDashboardSql(value, datasets.mstr);
    const sql = value.replace(/\s+/g, " ");
    assert.ok(sql.includes(`FROM ${key}_snapshots`));
    const midnight = "date_trunc('day', now(), 'Asia/Hong_Kong')";
    assert.ok(sql.includes(`timestamp_utc >= ${midnight} + INTERVAL '07:00'`));
    assert.ok(sql.includes(`timestamp_utc < ${midnight} + INTERVAL '09:00'`));
    assert.match(sql, /ORDER BY timestamp_utc DESC, id DESC\s+LIMIT 1;$/);
  }
});

test("browser and API exports preserve precision, escaping, formula protection and SQL order", () => {
  const ui=helpers();
  const rows = [
    {id:"9007199254740993",pct:"12.34567890123456789", memo:'line 1,\n"line 2"', "@tag":" =formula", amount:"-0.000000009"},
    {id:"1",pct:null,memo:{asset:"TRX"}, "@tag":"ok", amount:"900000000000000.123456"},
  ];
  const fields = Object.keys(rows[0]);
  const meta = fields.map(name=>({name}));
  const result = new PublicResult("csv");
  for (const r of rows) result.row(r,meta);
  assert.equal(ui.resultCsv({fields, rows}), result.finish(meta));
  assert.equal(ui.cellView("pct",rows[0].pct).text,"12.35%");
  assert.equal(ui.cellView("pct",rows[0].pct).exact,rows[0].pct+"%");
  assert.equal(ui.cellView("id",rows[0].id).text,rows[0].id);
  assert.equal(ui.cellView("amount",rows[1].amount).exact,"900,000,000,000,000.123456");
  assert.doesNotMatch(ui.td("label","<script>"),/<script>/);
});

test("expanding a number keeps it between the sticky column and the results edge", () => {
  const clicks = [];
  const document = {
    readyState: "loading",
    addEventListener(type, handler) { if (type === "click") clicks.push(handler); },
  };
  const context = { document, window: {} };
  for (const file of ["csv", "common"]) vm.runInNewContext(readFileSync("src/public/assets/" + file + ".js", "utf8"), context);
  const grid = { clientWidth: 294, scrollWidth: 420, scrollLeft: 60, getBoundingClientRect: () => ({ left: 13, right: 307 }) };
  const row = { querySelector: () => ({ contains: () => false, getBoundingClientRect: () => ({ right: 110 }) }) };
  const full = "180,222,608,051.18387";
  for (const [left, right] of [[178, 310], [85, 217], [130, 262]]) {
    grid.scrollLeft = 60;
    const target = {
      dataset: { other: full }, textContent: "180.22B",
      closest: selector => ({ ".precision": target, ".scroll-grid": grid, tr: row })[selector],
      getBoundingClientRect: () => ({ left, right }),
      getAttribute: key => target[key], setAttribute: (key, value) => { target[key] = value; },
    };
    for (const click of clicks) click({ target });
    const shift = grid.scrollLeft - 60;
    assert.equal(target.textContent, full);
    assert.ok(left - shift >= 110 && right - shift <= 307);
    if (left === 130) assert.equal(shift, 0);
    for (const click of clicks) click({ target });
    assert.equal(target.textContent, "180.22B");
    assert.equal(grid.scrollLeft, 60 + shift);
  }
});

test("SR and HE results have no row toggles, including custom queries, while Wallet retains its details", () => {
  const UI = helpers();
  const html = readFileSync("src/public/sr.html", "utf8");
  let table;
  const document = { createElement(tag) {
    const el = { append() {}, setAttribute() {}, classList: { add() {} } };
    if (tag === "table") table = el;
    return el;
  }};
  vm.runInNewContext(readFileSync("src/public/assets/tables.js", "utf8"), { UI, document });
  const data = { fields: ["realtimeranking", "name", "candidate_ranking", "candidate_name", "id"],
    rows: [2, 1].map(id => ({ id, realtimeranking: id, name: "SR " + id, candidate_ranking: id, candidate_name: "HE " + id })) };
  for (const tab of ["sr", "he", "wallet"]) {
    const tag = html.match(new RegExp(`<div [^>]*id="${tab}-result"[^>]*>`))?.[0] || "";
    const container = { append() {}, replaceChildren() {}, dataset: {}, classList: { toggle() {} },
      hasAttribute: name => tag.includes(name) };
    for (const preset of [tab, undefined]) {
      UI.renderTable(container, data, preset);
      assert.match(table.innerHTML, /data-sort=/);
      assert.match(table.innerHTML, /class="sort-icon" aria-hidden="true"/);
      if (tab === "wallet") assert.match(table.innerHTML, /class="reveal"/);
      else assert.doesNotMatch(table.innerHTML, /class="reveal"|data-row=|class="disclosure"/);
    }
  }
});

test("all navigation targets and eight SQL editors ship with their schema and local assets", () => {
  const files = new Set(readdirSync("src/public"));
  assert.equal(helpers().NAV.flatMap(group=>group.items).length,8);
  assert.match(readFileSync("src/public/assets/snapshot.svg", "utf8"), /<svg /);
  let editors = 0;
  for (const file of files) {
    if (!file.endsWith(".html")) continue;
    const html = readFileSync("src/public/"+file,"utf8");
    assert.match(html, /Tron Snapshot Dashboards<\/title>/);
    assert.match(html, /rel="icon" href="assets\/snapshot\.svg"/);
    editors += (html.match(/data-schema-tables=/g)||[]).length;
    if (html.includes("<textarea")) assert.match(html,/assets\/sql-schema.js/);
    for (const [,asset] of html.matchAll(/src="(assets\/[^"]+\.js)"/g)) {
      new vm.Script(readFileSync("src/public/"+asset,"utf8"), {filename:asset});
    }
  }
  assert.equal(editors,8);
  for(const page of helpers().NAV.flatMap(group=>group.items)) assert.ok(files.has(page.path.split("#")[0]));
});
