const TABLE = "troninc_revenue_snapshots";

const $ = (id) => document.getElementById(id);

const LATEST = `(SELECT * FROM ${TABLE} ORDER BY snapshot_time_utc DESC LIMIT 1) s`;


/* ======================================================
   NUMBER FORMATTING (cards)
   ====================================================== */

// Cuts a decimal string to at most `digits` decimals (no rounding), then adds separators.
function amount(value, digits = 6) {
  if (value === null || value === undefined || value === "") return "–";
  const [whole, fraction = ""] = String(value).split(".");
  return UI.formatNumber(fraction ? `${whole}.${fraction.slice(0, digits)}` : whole);
}

function usd(value) {
  if (value === null || value === undefined) return "–";
  return "$" + Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}


/* ======================================================
   LATEST SNAPSHOT: cards, assets, votes
   ====================================================== */

const kpi = UI.kpi;

function renderKpis(r) {
  $("latest-time").textContent = `Snapshot ${UI.formatHktUtc(r.snapshot_time_utc)} · id ${r.id}`;
  // Snapshots run every two hours.
  UI.setFreshness($("latest-fresh"), r.snapshot_time_utc, 3);

  $("kpis").innerHTML = [
    kpi("TRX available", amount(r.trx_available), "", "TRX"),
    kpi("TRX staked", amount(r.trx_staked),
      `Energy ${amount(r.trx_staked_energy)} · Bandwidth ${amount(r.trx_staked_bandwidth)}` +
      (Number(r.trx_delegated_out) ? ` · delegated out ${amount(r.trx_delegated_out)}` : ""), "TRX"),
    kpi("TRX unstaking", amount(r.trx_unstaking), `Withdrawable ${amount(r.trx_withdrawable)}`, "TRX"),
    kpi("Total TRX", amount(r.trx_total), "Available + staked + unstaking", "TRX"),
    kpi("Claimable voter/SR rewards", amount(r.claimable_reward_trx), "", "TRX"),
    kpi("sTRX", amount(r.strx_balance)),
    kpi("Votes", amount(r.votes_used), `TRON Power ${amount(r.vote_power)}`),
    kpi("Energy", amount(r.energy_available), `available of ${amount(r.energy_limit)}`),
    kpi("Bandwidth", amount(r.bandwidth_available), `available of ${amount(r.bandwidth_limit)}`),
    kpi("Total assets (USD)", usd(r.total_assets_usd),
      r.trx_price_usd === null ? "Tronscan prices unavailable" : `TRX $${Number(r.trx_price_usd).toFixed(4)}`),
  ].join("");
}

const ASSETS_SQL = `SELECT
  a->>'token_abbr' AS token,
  a->>'token_name' AS token_name,
  CASE a->>'token_type' WHEN '0' THEN 'TRX' WHEN '10' THEN 'TRC10' WHEN '20' THEN 'TRC20' ELSE a->>'token_type' END AS type,
  a->>'token_id' AS token_id,
  a->>'balance' AS balance,
  a->>'price_usd' AS price_usd,
  a->>'value_usd' AS value_usd
FROM ${LATEST}, jsonb_array_elements(s.assets) a
ORDER BY (a->>'value_usd')::numeric DESC NULLS LAST`;

// Runs a fixed query into a card; `emptyText` replaces "No results".
function loadList(name, sql, emptyText) {
  const status = $(`${name}-status`);
  return UI.runSqlInto({
    sql,
    container: $(`${name}-result`),
    status,
    buttons: [],
    onResult: (data) => {
      if (!data.rows.length) UI.setStatus(status, "empty", emptyText);
    }
  });
}

async function loadLatest() {
  const status = $("latest-status");
  const button = document.querySelector("#latest-card .card-actions button");

  await UI.run({ buttons: button, status }, async () => {
    const data = await UI.runSql(
      `SELECT * FROM ${TABLE} ORDER BY snapshot_time_utc DESC LIMIT 1`
    );

    if (!data.rows.length) {
      $("kpis").innerHTML = "";
      $("latest-fresh").hidden = true;
      UI.setStatus(status, "empty", "No snapshot yet.");
      return;
    }

    renderKpis(data.rows[0]);
    UI.setStatus(status, "", "");
  });

  loadList("assets", ASSETS_SQL, "No assets in the latest snapshot (or Tronscan was unavailable).");
}


/* ======================================================
   HISTORY: Load / Run / CSV (same flow as sr.html)
   ====================================================== */

const HISTORY = {
  columns: [
    "id",
    "snapshot_time_hkt",
    "trx_available",
    "trx_staked",
    "trx_unstaking",
    "trx_total",
    "claimable_reward_trx",
    "strx_balance",
    "votes_used",
    "energy_available",
    "bandwidth_available",
    "trx_price_usd",
    "total_assets_usd"
  ],
  timeColumn: "snapshot_time_hkt",
  limit: 48
};

const selectList = HISTORY.columns.map(c => "  " + c).join(",\n");

function defaultSql() {
  return `SELECT\n${selectList}\nFROM ${TABLE}\nORDER BY id DESC\nLIMIT ${HISTORY.limit}\n`;
}

function filteredSql(from, to) {
  let sql = `SELECT\n${selectList}\nFROM ${TABLE}\nWHERE 1=1\n`;
  if (from) sql += `AND ${HISTORY.timeColumn} >= '${from} 00:00:00'\n`;
  if (to) sql += `AND ${HISTORY.timeColumn} <= '${to} 23:59:59'\n`;
  return sql + `ORDER BY id DESC\nLIMIT ${HISTORY.limit}\n`;
}

// SQL the page itself last put in the box; Load asks before replacing anything else.
let lastSql = "";

function panel() {
  return {
    sql: $("history-sql").value,
    container: $("history-result"),
    status: $("history-status"),
    buttons: document.querySelectorAll("#history-tab button")
  };
}

function runHistory() {
  return UI.runSqlInto(panel());
}

function loadHistory() {
  const from = $("history-from").value;
  const to = $("history-to").value;
  const box = $("history-sql");

  if (from && to && from > to) {
    UI.setStatus($("history-status"), "error", "The From date is later than the To date.");
    return;
  }

  if (
    box.value !== lastSql &&
    !confirm("Load will replace the SQL you edited under Custom SQL. Continue?")
  ) {
    return;
  }

  box.value = lastSql = filteredSql(from, to);
  runHistory();
}


/* ======================================================
   INITIAL LOAD
   ====================================================== */

$("history-sql").value = lastSql = defaultSql();

document.getElementById("refresh-latest").addEventListener("click", loadLatest);
document.getElementById("load-history").addEventListener("click", loadHistory);
document.getElementById("history-csv").addEventListener("click", () => UI.downloadCsv(panel()));
document.getElementById("run-history").addEventListener("click", runHistory);
loadLatest().then(runHistory);
