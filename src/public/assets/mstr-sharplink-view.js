    // ============ Value formatting ============
    const fmtUSD2 = (v) =>
      v == null
        ? ""
        : "$" +
          Number(v).toLocaleString("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          });

    const fmtUSD0 = (v) =>
      v == null ? "" : "$" + Math.round(Number(v)).toLocaleString("en-US");

    const fmtUSD_M = (v) =>
      v == null ? "" : "$" + Number(v).toLocaleString("en-US");

    const fmtBTC = (v) =>
      v == null ? "" : "₿" + Number(v).toLocaleString("en-US");

    const fmtMnav = (v) =>
      v == null ? "" : Number(v).toFixed(2);

    const fmtMnavWithX = (v) =>
      v == null ? "" : Number(v).toFixed(2) + "x";

    const fmtNumber0 = (v) =>
      v == null ? "" : Number(v).toLocaleString("en-US");

    const fmtUsdBillion = (v) => {
      if (v == null) return "";
      const b = Number(v) / 1e9;
      return "$" + b.toFixed(2) + "B";
    };

    // ============ MSTR fields ============
    const MSTR_FIELDS = [
      { key: "id", label: "ID", fmt: (v) => v },
      { key: "timestamp_utc", label: "Timestamp", fmt: UI.timestamp },
      { key: "mstr_price", label: "MSTR Price", fmt: fmtUSD2 },
      { key: "market_cap_million", label: "Market Cap ($M)", fmt: fmtUSD_M },
      {
        key: "enterprise_value_million",
        label: "Enterprise Value ($M)",
        fmt: fmtUSD_M,
      },
      { key: "debt_million", label: "Debt ($M)", fmt: fmtUSD_M },
      { key: "pref_million", label: "Preferred ($M)", fmt: fmtUSD_M },
      { key: "btc_price", label: "BTC Price", fmt: fmtUSD2 },
      { key: "btc_holdings", label: "BTC Holdings", fmt: fmtBTC },
      { key: "btc_nav_million", label: "BTC NAV ($M)", fmt: fmtUSD_M },
      {
        key: "btc_nav_number_million",
        label: "BTC NAV Number ($M)",
        fmt: fmtUSD_M,
      },
      { key: "mnav", label: "mNAV", fmt: fmtMnav },
    ];

    // ============ SharpLink fields ============
    const SHARPLINK_FIELDS = [
      { key: "id", label: "ID", fmt: (v) => v },
      { key: "timestamp_utc", label: "Timestamp", fmt: UI.timestamp },
      { key: "sharplink_last_price", label: "SBET Price", fmt: fmtUSD2 },
      { key: "eth_last_price", label: "ETH Price", fmt: fmtUSD0 },
      {
        key: "impact3_market_cap",
        label: "Market Cap",
        fmt: fmtUSD0,
      },
      {
        key: "impact3_total_eth_holdings",
        label: "Total ETH Holdings",
        fmt: fmtNumber0,
      },
      {
        key: "impact3_eth_nav",
        label: "ETH NAV",
        fmt: fmtUsdBillion,
      },
      {
        key: "impact3_basic_mnav",
        label: "Basic mNAV",
        fmt: fmtMnavWithX,
      },
      {
        key: "impact3_fully_diluted_mnav",
        label: "Fully Diluted mNAV",
        fmt: fmtMnavWithX,
      },
      {
        key: "impact3_enterprise_value",
        label: "Enterprise Value",
        fmt: fmtUSD0,
      },
    ];

    // ============ Page elements ============
    const statusEl = document.getElementById("status-text");
    const mstrEl = document.getElementById("mstr-table");
    const sharplinkEl = document.getElementById("sharplink-table");
    const jsonRawEl = document.getElementById("json-raw");
    const escapeHtml = UI.escapeHtml;

    // ============ Field/value tables (shared by latest and history) ============

    // Headline metrics use company-specific units. SQL results retain all returned columns.
    function fieldCell(field, row) {
      if (field.key === "timestamp_utc") return UI.td(field.key, row[field.key]);
      const value = row[field.key];
      const text = field.fmt(value);
      const exact = value == null ? null : UI.formatNumber(String(value));
      return `<td class="num">${UI.cellContent({ text: String(text || "—"), exact })}</td>`;
    }

    function renderFieldTable(fields, row) {
      let html =
        '<div class="table-wrap"><table class="kv"><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody>';
      for (const field of fields) {
        html +=
          '<tr><th scope="row">' +
          escapeHtml(field.label) +
          "</th>" +
          fieldCell(field, row) +
          "</tr>";
      }
      html += "</tbody></table></div>";
      return html;
    }

    // ============ Latest snapshot ============

    function renderLatest(container, fields, obj, emptyText) {
      container.innerHTML = obj
        ? renderFieldTable(fields, obj)
        : '<div class="empty">' + emptyText + "</div>";
    }

    // Headline numbers per company; every field stays under "All fields".
    const fmtMillionAsBillion = (v) => (v == null ? "" : fmtUsdBillion(Number(v) * 1e6));
    const MSTR_KPIS = [
      ["MSTR price", "mstr_price", fmtUSD2],
      ["mNAV", "mnav", fmtMnavWithX],
      ["BTC holdings", "btc_holdings", fmtBTC],
      ["BTC NAV", "btc_nav_million", fmtMillionAsBillion],
    ];
    const SHARPLINK_KPIS = [
      ["SBET price", "sharplink_last_price", fmtUSD2],
      ["Basic mNAV", "impact3_basic_mnav", fmtMnavWithX],
      ["ETH holdings", "impact3_total_eth_holdings", fmtNumber0],
      ["ETH NAV", "impact3_eth_nav", fmtUsdBillion],
    ];

    function renderKpis(name, kpis, row) {
      document.getElementById(`${name}-kpis`).innerHTML = row
        ? kpis.map(([label, key, fmt]) => {
          const raw = row[key];
          const exact = key === "btc_nav_million" && raw != null ? `$${UI.formatNumber(String(raw))}M` : raw;
          return UI.kpi(label, fmt(raw) || "—", null, null, exact);
        }).join("")
        : "";
      const stamp = document.getElementById(`${name}-time`);
      stamp.textContent = row ? `Snapshot #${row.id}` : "No snapshot found";
      UI.sample(stamp, name, row?.timestamp_utc);
    }

    function showLatest(data) {
      jsonRawEl.textContent = JSON.stringify(data, null, 2);
      renderKpis("mstr", MSTR_KPIS, data.mstr);
      renderKpis("sharplink", SHARPLINK_KPIS, data.sharplink);
      renderLatest(mstrEl, MSTR_FIELDS, data.mstr, "No MSTR snapshot found");
      renderLatest(
        sharplinkEl,
        SHARPLINK_FIELDS,
        data.sharplink,
        "No SharpLink snapshot found"
      );
    }

    function loadLatestOnly() {
      return UI.run(
        {
          status: statusEl,
          loading: "Loading latest from DB...",
          onError: (err) => {
            jsonRawEl.textContent =
              "Error while calling /api/mstr-sharplink/latest:\n" + err.message;
          },
        },
        async () => {
          const data = await UI.requestJson("/api/mstr-sharplink/latest");
          showLatest(data);
          UI.setStatus(statusEl, "", "");
        }
      );
    }

    // ============ History: default SQL ============

    function getTodayHkt0730WindowUtcIso() {
      // Current time (UTC)
      const now = new Date();
      const utcMs = now.getTime();

      // Shift to HKT (UTC+8) to get today's date there
      const hktMs = utcMs + 8 * 60 * 60 * 1000;
      const hktNow = new Date(hktMs);

      const y = hktNow.getUTCFullYear();
      const m = hktNow.getUTCMonth(); // 0-based
      const d = hktNow.getUTCDate();

      // HKT 07:30 => UTC  -1:30
      const startUtc = new Date(Date.UTC(y, m, d, -1, 30, 0));
      // HKT 08:00 => UTC  0:00
      const endUtc = new Date(Date.UTC(y, m, d, 0, 0, 0));

      return {
        startIso: startUtc.toISOString(),
        endIso: endUtc.toISOString(),
      };
    }

    function initDefaultSqlForQueries() {
      const mstrSql = document.getElementById("mstr-sql");
      const sharplinkSql = document.getElementById("sharplink-sql");

      const { startIso, endIso } = getTodayHkt0730WindowUtcIso();

      const whereBlock =
        `WHERE timestamp_utc >= '${startIso}'\n` +
        `  AND timestamp_utc < '${endIso}'`;

      mstrSql.value =
        `SELECT *\n` +
        `FROM mstr_snapshots\n` +
        `${whereBlock}\n` +
        `ORDER BY timestamp_utc ASC\n` +
        `LIMIT 1;`;

      sharplinkSql.value =
        `SELECT *\n` +
        `FROM sharplink_snapshots\n` +
        `${whereBlock}\n` +
        `ORDER BY timestamp_utc ASC\n` +
        `LIMIT 1;`;
    }

    // ============ History: run SQL ============

    function bindHistory(key) {
      const editor = document.getElementById(`${key}-sql`);
      const status = document.getElementById(`${key}-sql-status`);
      const container = document.getElementById(`${key}-sql-result`);
      const run = document.getElementById(`run-${key}-sql-btn`);
      const csv = document.getElementById(`csv-${key}-btn`);
      const panel = () => ({ editor, sql: editor.value, apiBase: editor.dataset.apiBase, container, status, buttons: [run, csv] });
      run.onclick = () => UI.runSqlInto(panel());
      csv.onclick = () => UI.downloadCsv(panel());
    }

    bindHistory("mstr");
    bindHistory("sharplink");
    initDefaultSqlForQueries();
    loadLatestOnly();
