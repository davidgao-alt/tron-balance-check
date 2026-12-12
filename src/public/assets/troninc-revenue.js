const TABLE = "troninc_revenue_snapshots";

const $ = (id) => document.getElementById(id);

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
  $("latest-time").textContent = `Snapshot #${r.id}`;
  UI.sample($("latest-time"), "revenue", r.snapshot_time_utc);

  $("kpis").innerHTML = [
    kpi("Total assets", usd(r.total_assets_usd), r.trx_price_usd == null ? "Price unavailable" : `TRX $${Number(r.trx_price_usd).toFixed(4)}`, null, r.total_assets_usd),
    kpi("Total TRX", amount(r.trx_total), "Available + staked + unstaking"),
    kpi("Available TRX", amount(r.trx_available)),
    kpi("Claimable TRX", amount(r.claimable_reward_trx)),
  ].join("");
  $("resources").innerHTML = [
    kpi("TRX staked", amount(r.trx_staked),
      `Energy ${amount(r.trx_staked_energy)} · Bandwidth ${amount(r.trx_staked_bandwidth)}` +
      (Number(r.trx_delegated_out) ? ` · delegated out ${amount(r.trx_delegated_out)}` : ""), "TRX"),
    kpi("TRX unstaking", amount(r.trx_unstaking), `Withdrawable ${amount(r.trx_withdrawable)}`, "TRX"),
    kpi("sTRX", amount(r.strx_balance), null, null, r.strx_balance),
    kpi("Votes", amount(r.votes_used), `TRON Power ${amount(r.vote_power)}`),
    kpi("Energy", amount(r.energy_available), `available of ${amount(r.energy_limit)}`),
    kpi("Bandwidth", amount(r.bandwidth_available), `available of ${amount(r.bandwidth_limit)}`),
  ].join("");
}

// Render the assets from the same snapshot as the wallet totals.
function showAssets(assets) {
  const type = { "0": "TRX", "10": "TRC10", "20": "TRC20" };
  const rows = (Array.isArray(assets) ? assets : []).map(a => ({
    token: a.token_abbr, token_name: a.token_name, type: type[a.token_type] ?? a.token_type,
    token_id: a.token_id, balance: a.balance, price_usd: a.price_usd, value_usd: a.value_usd,
  })).sort((a,b) => Number(b.value_usd ?? -1) - Number(a.value_usd ?? -1));
  UI.renderTable($("assets-result"), { fields: Object.keys(rows[0] || {}), rows }, "assets");
  UI.setStatus($("assets-status"), rows.length ? "success" : "empty",
    rows.length ? UI.rowsSummary(rows.length) : "No assets available for this snapshot.");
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
      UI.sample($("latest-time"), "revenue", null);
      $("latest-time").textContent = $("resources").innerHTML = "";
      showAssets([]);
      UI.setStatus(status, "empty", "No snapshot yet.");
      return;
    }

    renderKpis(data.rows[0]);
    showAssets(data.rows[0].assets);
    UI.setStatus(status, "", "");
  });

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
  if (to) sql += `AND ${HISTORY.timeColumn} < TIMESTAMP '${to} 00:00:00' + INTERVAL '24 hours'\n`;
  return sql + `ORDER BY id DESC\nLIMIT ${HISTORY.limit}\n`;
}

// SQL the page itself last put in the box; Load asks before replacing anything else.
let lastSql = "";

function panel() {
  return {
    editor: $("history-sql"), sql: $("history-sql").value,
    preset: $("history-sql").value === lastSql ? "revenue" : undefined,
    container: $("history-result"),
    status: $("history-status"),
    buttons: document.querySelectorAll("#history-tab .toolbar button, #run-history")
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
loadLatest();
runHistory();
