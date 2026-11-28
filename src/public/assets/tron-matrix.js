const $ = id => document.getElementById(id);
const source = `FROM sr_snapshots
WHERE address = '${$("address").textContent}' AND account_status IS NOT NULL`;
const latestOrder = "ORDER BY timestamputc DESC, id DESC";
const srFields = [
  ["Account status", "account_status"], ["Realtime rank", "realtimeranking"], ["Votes received", "realtimevotes"],
  ["Vote share (%)", "votespercentage"], ["Commission (%)", "brokerage"], ["Voter share (%)", "voterbrokerage"],
  ["Blocks produced", "producedtotal"], ["Production efficiency (%)", "producedefficiency"], ["Claimable rewards (TRX)", "claimable_trx"]
];
const walletFields = [
  ["Available TRX", "trxAvailable"], ["Staked TRX", "trxStaked"], ["Unstaking TRX", "trxUnstaking"],
  ["Total TRX", "trxTotal"], ["sTRX balance", "strxBalance"], ["Votes cast", "votesUsed"],
  ["Energy available", "energyAvailable"], ["Bandwidth available", "bandwidthAvailable"], ["Total assets (USD)", "totalAssetsUsd"]
];

const highlightKeys = new Set(["account_status", "realtimeranking", "trxAvailable", "trxTotal"]);

function metrics(id, fields, row) {
  const list = $(id);
  list.replaceChildren();
  for (const [label, key] of fields) {
    const term = document.createElement("dt");
    const value = document.createElement("dd");
    term.textContent = label;
    const raw = row[key];
    value.classList.toggle("missing", raw == null);
    value.textContent = raw == null ? "—" : key === "account_status" ? raw : UI.formatNumber(String(raw));
    const group = document.createElement("div");
    group.append(term, value);
    list.append(group);
  }
}

function latest() {
  const status = $("latest-status");
  const showMetrics = visible => {
    $("highlights").hidden = !visible;
    if (!visible) $("latest-fresh").hidden = true;
    $("metrics").hidden = !visible;
  };
  return UI.run({status, buttons: $("refresh"), onError: () => showMetrics(false)}, async () => {
    const columns = srFields.map(([, key]) => key);
    const wallet = walletFields.map(([, key]) => `wallet_snapshot->>'${key}' AS "${key}"`);
    const {rows} = await UI.runSql(`SELECT timestamputc, ${[...columns, ...wallet].join(", ")} ${source} ${latestOrder} LIMIT 1`);
    const row = rows[0];
    showMetrics(Boolean(row));
    if (!row) return UI.setStatus(status, "empty", "No Tron Matrix snapshot yet.");
    $("highlights").innerHTML = [...srFields, ...walletFields]
      .filter(([, key]) => highlightKeys.has(key))
      .map(([label, key]) => UI.kpi(label, row[key] == null ? "—" : key === "account_status" ? row[key] : UI.formatNumber(String(row[key]))))
      .join("");
    metrics("sr-metrics", srFields.filter(([, key]) => !highlightKeys.has(key)), row);
    metrics("wallet-metrics", walletFields.filter(([, key]) => !highlightKeys.has(key)), row);
    UI.setStatus(status, "", `Snapshot ${UI.formatHktUtc(row.timestamputc)}`);
    // Snapshots run every two hours.
    UI.setFreshness($("latest-fresh"), row.timestamputc, 3);
  });
}

function historySql(from, to) {
  const lines = [`SELECT timestamputc AT TIME ZONE 'Asia/Hong_Kong' AS snapshot_hkt,
       account_status, realtimeranking, realtimevotes, producedtotal, claimable_trx,
       (wallet_snapshot->>'trxAvailable')::numeric AS trx_available,
       (wallet_snapshot->>'trxStaked')::numeric AS trx_staked,
       (wallet_snapshot->>'trxTotal')::numeric AS trx_total,
       (wallet_snapshot->>'totalAssetsUsd')::numeric AS total_assets_usd`, source];
  if (from) lines.push(`AND timestamputc >= TIMESTAMPTZ '${from} 00:00:00+08'`);
  if (to) lines.push(`AND timestamputc < TIMESTAMPTZ '${to} 00:00:00+08' + INTERVAL '24 hours'`);
  return [...lines, latestOrder, "LIMIT 48"].join("\n");
}

let lastSql = historySql("", "");
$("query").value = lastSql;
const panel = () => ({sql: $("query").value, status: $("query-status"), container: $("results"), buttons: $("history-controls").querySelectorAll("button")});
$("run").onclick = () => UI.runSqlInto(panel());
$("csv").onclick = () => UI.downloadCsv(panel());
$("load").onclick = () => {
  const from = $("from").value, to = $("to").value;
  if (from && to && from > to) return UI.setStatus($("query-status"), "error", "From must be on or before To.");
  if ($("query").value !== lastSql && !confirm("Load will replace your edited SQL. Continue?")) return;
  $("query").value = lastSql = historySql(from, to);
  UI.runSqlInto(panel());
};
$("refresh").onclick = latest;

let historyLoaded = false;
function showView() {
  const view = location.hash === "#sql" ? "sql" : "overview";
  for (const panel of document.querySelectorAll("[data-view]")) {
    panel.hidden = panel.dataset.view !== view;
  }
  for (const id of ["overview", "sql"]) {
    $(id + "-link").classList.toggle("active", id === view);
    if (id === view) $(id + "-link").setAttribute("aria-current", "page");
    else $(id + "-link").removeAttribute("aria-current");
  }
  if (view === "overview") latest();
  else if (!historyLoaded) { historyLoaded = true; UI.runSqlInto(panel()); }
}
window.addEventListener("hashchange", showView);
showView();
