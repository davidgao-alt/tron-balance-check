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

    // UTC ISO string → "YYYY-MM-DD HH:mm:ss" shifted by the given offset (hours)
    function formatWithOffset(utcStr, hours) {
      if (!utcStr) return "";
      const d = new Date(utcStr);
      if (isNaN(d.getTime())) return "";
      const t = new Date(d.getTime() + hours * 60 * 60 * 1000);
      const pad = (n) => String(n).padStart(2, "0");
      const y = t.getUTCFullYear();
      const m = pad(t.getUTCMonth() + 1);
      const day = pad(t.getUTCDate());
      const hh = pad(t.getUTCHours());
      const mm = pad(t.getUTCMinutes());
      const ss = pad(t.getUTCSeconds());
      return `${y}-${m}-${day} ${hh}:${mm}:${ss}`;
    }

    // timestamp_utc shown as "… UTC · … HKT"
    const fmtUtcHkt = (v) => {
      const utc = formatWithOffset(v, 0);
      if (!utc) return v == null ? "" : String(v);
      return `${utc} UTC · ${formatWithOffset(v, 8)} HKT`;
    };

    // ============ MSTR fields (shared by latest and history) ============
    const MSTR_FIELDS = [
      { key: "id", label: "ID", fmt: (v) => v },
      { key: "timestamp_utc", label: "Timestamp", fmt: fmtUtcHkt },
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
      { key: "timestamp_utc", label: "Timestamp", fmt: fmtUtcHkt },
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
    const refreshBtn = document.getElementById("refresh-btn");
    const statusEl = document.getElementById("status-text");
    const mstrEl = document.getElementById("mstr-table");
    const sharplinkEl = document.getElementById("sharplink-table");
    const jsonRawEl = document.getElementById("json-raw");
    const freshEl = document.getElementById("latest-fresh");
    const escapeHtml = UI.escapeHtml;

    // ============ Field/value tables (shared by latest and history) ============

    // One cell: configured fields use this page's formats; other custom SQL columns use the shared format
    function fieldCell(field, row, numeric) {
      if (field.generic) return UI.td(field.key, row[field.key]);
      const cls = numeric && field.key !== "timestamp_utc" ? ' class="num"' : "";
      return `<td${cls}>${escapeHtml(field.fmt(row[field.key]))}</td>`;
    }

    function renderFieldTable(fields, row) {
      let html =
        '<div class="table-wrap"><table class="kv"><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody>';
      for (const field of fields) {
        html +=
          '<tr><th scope="row">' +
          escapeHtml(field.label) +
          "</th>" +
          fieldCell(field, row, false) +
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
        ? kpis.map(([label, key, fmt]) => UI.kpi(label, fmt(row[key]) || "—")).join("")
        : "";
      document.getElementById(`${name}-time`).textContent = row
        ? `Snapshot ${UI.formatHktUtc(row.timestamp_utc)} · id ${row.id}`
        : "";
    }

    function showLatest(data) {
      jsonRawEl.textContent = JSON.stringify(data, null, 2);
      renderKpis("mstr", MSTR_KPIS, data.mstr);
      renderKpis("sharplink", SHARPLINK_KPIS, data.sharplink);
      // Hourly snapshots; the badge follows the older of the two.
      const times = [data.mstr, data.sharplink].filter(Boolean).map((r) => new Date(r.timestamp_utc));
      if (times.length) UI.setFreshness(freshEl, new Date(Math.min(...times)), 2);
      else freshEl.hidden = true;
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
          buttons: refreshBtn,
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

    // Refresh fetches the sources and inserts a new snapshot: the button is disabled meanwhile, and on failure the data on the page is kept
    function refreshAndInsert(password) {
      return UI.run(
        {
          buttons: refreshBtn,
          status: statusEl,
          loading: "Refreshing: fetching sources and inserting a new snapshot...",
          onError: (err) => {
            UI.setStatus(
              statusEl,
              "error",
              "Refresh failed: " + err.message + ". The data below has not been updated."
            );
            jsonRawEl.textContent =
              "Error while calling /api/mstr-sharplink/refresh:\n" + err.message;
          },
        },
        async () => {
          const data = await UI.requestJson("/api/mstr-sharplink/refresh", {
            method: "POST",
            headers: { Authorization: "Bearer " + password },
            redirect: "error",
          });
          if (data.outcome === "running") {
            UI.setStatus(statusEl, "", "A refresh is already running.");
            return;
          }
          if (data.outcome === "recent") {
            showLatest(await UI.requestJson("/api/mstr-sharplink/latest"));
            UI.setStatus(statusEl, "", "A refresh was attempted in the last minute. Showing the latest saved snapshots.");
            return;
          }
          showLatest(data);

          const idInfo = data.inserted
            ? ` (MSTR id ${data.inserted.mstrId}, SBET id ${data.inserted.sharplinkId})`
            : "";

          UI.setStatus(statusEl, "success", "Refreshed at " + UI.timeNow() + idInfo);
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

    function runSqlQuery(editor, targetEl, sqlStatusEl, buttons, fields, name) {
      const sql = editor.value;
      if (!sql.trim()) {
        UI.setStatus(sqlStatusEl, "error", "Please enter a SQL query.");
        targetEl.innerHTML = "";
        return;
      }

      return UI.run(
        {
          buttons,
          status: sqlStatusEl,
          loading: "Running...",
          onError: (err) => {
            targetEl.innerHTML =
              '<div class="empty">Query failed: ' + escapeHtml(err.message) + "</div>";
          },
        },
        async () => {
          const data = await UI.runSql(sql, editor.dataset.apiBase);
          UI.setStatus(
            sqlStatusEl,
            data.rows.length ? "success" : "empty",
            UI.rowsSummary(data.rows.length)
          );
          renderHistory(targetEl, data.rows, data.fields, fields, name);
        }
      );
    }

    // One row: title + field table; several rows: one table row per snapshot
    function renderHistory(container, rows, resultFields, fields, name) {
      if (rows.length === 0) {
        container.innerHTML = '<div class="empty">No result found</div>';
        return;
      }

      // Show only the known fields the query returned; if none (custom SQL), show the returned columns as they are
      fields = fields.filter((f) => resultFields.includes(f.key));
      if (fields.length === 0) {
        fields = resultFields.map((key) => ({ key, label: key, generic: true }));
      }

      if (rows.length === 1) {
        const row = rows[0];
        const title = `${name} snapshot – ${fmtUtcHkt(row.timestamp_utc) || "N/A"}`;

        container.innerHTML =
          `<h3 class="result-title">${escapeHtml(title)}</h3>` +
          renderFieldTable(fields, row);
        return;
      }

      const head = fields
        .map(
          (f) =>
            `<th${!f.generic && f.key !== "timestamp_utc" ? ' class="num"' : ""}>` +
            escapeHtml(f.label) +
            "</th>"
        )
        .join("");
      const body = rows
        .map((row) => "<tr>" + fields.map((f) => fieldCell(f, row, true)).join("") + "</tr>")
        .join("");

      container.innerHTML =
        '<div class="table-wrap"><table><thead><tr>' +
        head +
        "</tr></thead><tbody>" +
        body +
        "</tbody></table></div>";
    }

    // ============ Events and start-up ============
    const ownerDialog = document.getElementById("owner-dialog");
    const ownerForm = document.getElementById("owner-form");
    const passwordInput = document.getElementById("owner-password");
    refreshBtn.addEventListener("click", () => ownerDialog.showModal());
    document.getElementById("cancel-refresh").addEventListener("click", () => ownerDialog.close());
    ownerDialog.addEventListener("close", () => ownerForm.reset());
    ownerForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const password = passwordInput.value;
      ownerForm.reset();
      ownerDialog.close();
      refreshAndInsert(password);
    });

    function bindHistory(key, fields, name) {
      const editor = document.getElementById(`${key}-sql`);
      const status = document.getElementById(`${key}-sql-status`);
      const result = document.getElementById(`${key}-sql-result`);
      const run = document.getElementById(`run-${key}-sql-btn`);
      const csv = document.getElementById(`csv-${key}-btn`);
      const buttons = [run, csv];
      run.addEventListener("click", () => runSqlQuery(editor, result, status, buttons, fields, name));
      csv.addEventListener("click", () => UI.downloadCsv({
        sql: editor.value, apiBase: editor.dataset.apiBase, status, buttons,
      }));
    }

    bindHistory("mstr", MSTR_FIELDS, "MSTR");
    bindHistory("sharplink", SHARPLINK_FIELDS, "SharpLink");
    initDefaultSqlForQueries();
    loadLatestOnly();
