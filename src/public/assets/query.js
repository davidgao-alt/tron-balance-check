    // -------- Panels (site navigation links to query.html and query.html#sql) --------
    const VIEWS = {
      top5: {
        title: "On-chain sTRX Activity",
        sub: "sTRX deposits and withdrawals read from the chain.",
      },
      sql: {
        title: "Wallet Snapshots",
        sub: "Hourly wallet valuations · Read-only SQL",
      },
    };

    function showView() {
      const view = location.hash === "#sql" ? "sql" : "top5";
      document.getElementById("panel-top5").hidden = view !== "top5";
      document.getElementById("panel-sql").hidden = view !== "sql";
      document.getElementById("page-title").textContent = VIEWS[view].title;
      document.getElementById("page-sub").textContent = VIEWS[view].sub;
      if (view === "sql" && !loaded) { loaded = true; UI.runSqlInto(panel()); }
      document.title = `${VIEWS[view].title} · Tron Snapshot Dashboards`;
    }

    window.addEventListener("hashchange", showView);

    // Default cut-off: today (UTC).
    document.getElementById("date").value = new Date().toISOString().slice(0, 10);

    // -------- Panel 1: sTRX Top5 logic (shared with index.html, see assets/common.js) --------
    UI.setupTop5({
      form: document.getElementById('form-top5'),
      date: document.getElementById('date'),
      lookback: document.getElementById('lookback'),
      status: document.getElementById('msg-top5'),
      tableWrap: document.getElementById('tbl-top5-wrap'),
      rawBox: document.getElementById('raw-top5-box'),
      raw: document.getElementById('raw-top5'),
    });

    // -------- Panel 2: SQL Query logic --------
    const sqlBox = document.getElementById("sqlBox");
    const sqlStatus = document.getElementById("sqlStatus");
    const jsonOutput = document.getElementById("jsonOutput");
    const sqlButtons = [document.getElementById("btn-run-sql"), document.getElementById("btn-csv")];

    let loaded = false;
    const original = sqlBox.value;
    function panel() {
      const standard = sqlBox.value === original;
      return {
        editor: sqlBox, apiBase: sqlBox.dataset.apiBase, sql: sqlBox.value, preset: standard ? "wallet" : undefined,
        container: document.getElementById("tableContainer"), status: sqlStatus, buttons: sqlButtons,
        onResult: data => {
          const title = document.getElementById("wallet-title");
          title.textContent = standard ? "Latest valuations" : "Query results";
          UI.sample(title, "wallet", standard ? data.rows[0]?.captured_at : null);
          jsonOutput.textContent = JSON.stringify(data, null, 2);
        },
      };
    }
    sqlButtons[0].onclick = () => UI.runSqlInto(panel());
    sqlButtons[1].onclick = () => UI.downloadCsv(panel());
    showView();
