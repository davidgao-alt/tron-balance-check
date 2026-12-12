/* ======================================================
   DATASETS (one config per panel; SQL text is built from it)
   ====================================================== */

const TABS = {
  sr: {
    title: "SR Metrics",
    sub: "Votes and rewards by Super Representative · Every 2 hours",
    table: "sr_snapshots",
    predicate: "(account_status IS NULL OR account_status = 'SR')",
    columns: [
      "id",
      "timestamputc",
      "timestamphkt",
      "realtimeranking",
      "name",
      "realtimevotes",
      "changevotes",
      "brokerage",
      "voterbrokerage",
      "annualizedrate",
      "votespercentage",
      "claimable_trx"
    ],
    timeColumn: "timestamputc", offset: "+08",
    limit: 27
  },
  he: {
    title: "HE Votes",
    sub: "Votes and share of each candidate’s total · Every 6 hours",
    table: "he_vote_snapshots",
    columns: [
      "id",
      "snapshot_time_utc",
      "candidate_name",
      "candidate_ranking",
      "he_votes",
      "candidate_total_votes",
      "pct"
    ],
    timeColumn: "snapshot_time_utc", offset: "+00",
    limit: 27
  }
};

const el = (tab, name) => document.getElementById(`${tab}-${name}`);

const selectList = (cfg) => cfg.columns.map(c => "  " + c).join(",\n");

// SQL in the Custom SQL box when the page opens.
function defaultSql(cfg) {
  return `SELECT\n${selectList(cfg)}\nFROM ${cfg.table}${cfg.predicate ? "\nWHERE " + cfg.predicate : ""}\nORDER BY id DESC\nLIMIT ${cfg.limit}\n`;
}

// SQL written by Load for the chosen dates.
function filteredSql(cfg, from, to) {
  let sql = `SELECT\n${selectList(cfg)}\nFROM ${cfg.table}\nWHERE ${cfg.predicate || "1=1"}\n`;
  if (from) sql += `  AND ${cfg.timeColumn} >= TIMESTAMPTZ '${from} 00:00:00${cfg.offset}'\n`;
  if (to) sql += `  AND ${cfg.timeColumn} < TIMESTAMPTZ '${to} 00:00:00${cfg.offset}' + INTERVAL '24 hours'\n`;
  return sql + `ORDER BY id DESC\nLIMIT ${cfg.limit}\n`;
}

/* ======================================================
   RUN / CSV / LOAD
   (request, status and table helpers: assets/common.js)
   ====================================================== */

// SQL the page itself last put in each box; Load asks before replacing anything else.
const lastSql = {};

// Panels whose data has been queried at least once.
const loaded = {};

function panel(tab) {
  const sql = el(tab, "sql").value;
  const generated = sql === lastSql[tab];
  return {
    editor: el(tab, "sql"), sql, preset: generated ? tab : undefined,
    onResult(data) {
      el(tab, "label").textContent = generated ? (tab === "sr" ? "Representatives" : "Candidates") : "Query results";
      const times = data.rows.map(row => Date.parse(row[tab === "sr" ? "timestamputc" : "snapshot_time_utc"])).filter(Number.isFinite);
      const latest = sql === defaultSql(TABS[tab]) && times.length ? new Date(Math.max(...times)).toISOString() : null;
      UI.sample(el(tab, "label"), tab, latest);
    },
    container: el(tab, "result"),
    status: el(tab, "status"),
    buttons: el(tab, "tab").querySelectorAll("button[data-action]:not([data-action=sql])")
  };
}

function runTab(tab) {
  loaded[tab] = true;
  return UI.runSqlInto(panel(tab));
}

function downloadTab(tab) {
  return UI.downloadCsv(panel(tab));
}

function loadTab(tab) {
  const from = el(tab, "from").value;
  const to = el(tab, "to").value;
  const box = el(tab, "sql");

  if (from && to && from > to) {
    UI.setStatus(el(tab, "status"), "error", "The From date is later than the To date.");
    return;
  }

  if (box.value !== lastSql[tab] && !confirm("Load will replace the SQL you edited under Custom SQL. Continue?")) {
    return;
  }

  box.value = lastSql[tab] = filteredSql(TABS[tab], from, to);
  runTab(tab);
}

function toggleSql(tab) {
  const editor = el(tab, "editor");
  editor.hidden = !editor.hidden;
  el(tab, "tab").querySelector("[data-action=sql]").setAttribute("aria-expanded", String(!editor.hidden));
}

const ACTIONS = { sql: toggleSql, load: loadTab, run: runTab, csv: downloadTab };

for (const tab of Object.keys(TABS)) {
  el(tab, "sql").value = lastSql[tab] = defaultSql(TABS[tab]);
  el(tab, "tab").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (button) ACTIONS[button.dataset.action](tab);
  });
}

/* ======================================================
   PANEL SWITCH (site navigation links to sr.html and sr.html#he)
   ====================================================== */

function showTab() {
  const tab = location.hash === "#he" ? "he" : "sr";
  for (const name of Object.keys(TABS)) el(name, "tab").hidden = name !== tab;

  document.getElementById("page-title").textContent = TABS[tab].title;
  document.getElementById("page-sub").textContent = TABS[tab].sub;
  document.title = `${TABS[tab].title} · Tron Snapshot Dashboards`;

  // A panel is only queried once it is opened.
  if (!loaded[tab]) runTab(tab);
}

window.addEventListener("hashchange", showTab);
showTab();
