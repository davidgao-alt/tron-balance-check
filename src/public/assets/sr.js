/* ======================================================
   DATASETS (one config per panel; SQL text is built from it)
   ====================================================== */

const TABS = {
  sr: {
    title: "SR Metrics",
    sub: "Votes, vote share, brokerage and claimable rewards by Super Representative. Snapshots every two hours.",
    table: "sr_snapshots",
    predicate: "(account_status IS NULL OR account_status = 'SR')",
    columns: [
      "id",
      "timestamputc",
      "timestamphkt",
      "name",
      "realtimevotes",
      "brokerage",
      "voterbrokerage",
      "annualizedrate",
      "votespercentage",
      "claimable_trx"
    ],
    timeColumn: "timestamphkt",
    limit: 28
  },
  he: {
    title: "HE Vote Snapshot",
    sub: "HE votes per candidate and their share of each candidate's total votes.",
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
    timeColumn: "snapshot_time_utc",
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
  if (from) sql += `  AND ${cfg.timeColumn} >= '${from} 00:00:00'\n`;
  if (to) sql += `  AND ${cfg.timeColumn} <= '${to} 23:59:59'\n`;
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
  return {
    sql: el(tab, "sql").value,
    container: el(tab, "result"),
    status: el(tab, "status"),
    buttons: el(tab, "tab").querySelectorAll("button")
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

const ACTIONS = { load: loadTab, run: runTab, csv: downloadTab };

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
  document.title = `${TABS[tab].title} · TRON Dashboards`;

  // A panel is only queried once it is opened.
  if (!loaded[tab]) runTab(tab);
}

window.addEventListener("hashchange", showTab);
showTab();
