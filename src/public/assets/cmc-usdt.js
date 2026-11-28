const $ = id => document.getElementById(id);

function supplySql(from, to, limit) {
  const lines = [
    "SELECT id, inserted_at AS snapshot_utc, last_updated AS cmc_updated_utc,",
    "       circulating_supply, total_supply",
    "FROM public.cmc_usdt_supply_snapshots",
    "WHERE cmc_id = 825"
  ];
  if (from) lines.push(`  AND inserted_at >= TIMESTAMPTZ '${from} 00:00:00+00'`);
  if (to) lines.push(`  AND inserted_at < TIMESTAMPTZ '${to} 00:00:00+00' + INTERVAL '24 hours'`);
  return [...lines, "ORDER BY inserted_at DESC NULLS LAST, id DESC", `LIMIT ${limit}`].join("\n");
}

function latest() {
  const status = $("latest-status");
  const hide = () => { $("supply").hidden = true; $("latest-fresh").hidden = true; };
  return UI.run({ status, buttons: $("refresh"), onError: hide }, async () => {
    const { rows } = await UI.runSql(supplySql("", "", 1), apiOrigin);
    const row = rows[0];
    if (!row) {
      hide();
      return UI.setStatus(status, "empty", "No USDT snapshots yet.");
    }
    const amount = (v) => (v == null ? "—" : UI.formatNumber(String(v)));
    $("supply").innerHTML =
      UI.kpi("Circulating supply", amount(row.circulating_supply), "", "USDT") +
      UI.kpi("Total supply", amount(row.total_supply), "", "USDT");
    $("supply").hidden = false;
    const captured = UI.formatHktUtc(row.snapshot_utc);
    UI.setStatus(status, "", captured ? `Captured ${captured}` : `Snapshot #${row.id}`);
    // One snapshot a day.
    UI.setFreshness($("latest-fresh"), row.snapshot_utc, 26);
  });
}

const query = $("query");
const apiOrigin = query.dataset.queryOrigin;
const status = $("query-status");
let generatedSql = supplySql("", "", 50);
query.value = generatedSql;

function panel() {
  return { apiOrigin, sql: query.value, status, container: $("results"), buttons: $("history").querySelectorAll("button") };
}

$("filters").onsubmit = event => {
  event.preventDefault();
  const from = $("from").value;
  const to = $("to").value;
  if (from && to && from > to) return UI.setStatus(status, "error", "From must be on or before To.");
  if (query.value !== generatedSql && !confirm("Replace your edited SQL with the date-filtered query?")) return;
  generatedSql = supplySql(from, to, from || to ? 200 : 50);
  query.value = generatedSql;
  UI.runSqlInto(panel());
};
$("run").onclick = () => UI.runSqlInto(panel());
$("csv").onclick = () => UI.downloadCsv(panel());
$("refresh").onclick = latest;

latest();
UI.runSqlInto(panel());
