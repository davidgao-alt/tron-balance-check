    // -------- Panels (site navigation links to query.html and query.html#sql) --------
    const VIEWS = {
      top5: {
        title: "On-chain sTRX Activity",
        sub: "sTRX deposits and withdrawals read from the chain.",
      },
      sql: {
        title: "Wallet Snapshots",
        sub: "Hourly wallet valuations from wallet-snapshot-cron: query and export as CSV.",
      },
    };

    function showView() {
      const view = location.hash === "#sql" ? "sql" : "top5";
      document.getElementById("panel-top5").hidden = view !== "top5";
      document.getElementById("panel-sql").hidden = view !== "sql";
      document.getElementById("page-title").textContent = VIEWS[view].title;
      document.getElementById("page-sub").textContent = VIEWS[view].sub;
      document.title = `${VIEWS[view].title} · TRON Dashboards`;
    }

    window.addEventListener("hashchange", showView);
    showView();

    // Default cut-off: today (UTC).
    document.getElementById("date").value = new Date().toISOString().slice(0, 10);

    // -------- Panel 1: sTRX Top5 logic (shared with index.html, see assets/common.js) --------
    UI.setupTop5({
      form: document.getElementById('form-top5'),
      date: document.getElementById('date'),
      lookback: document.getElementById('lookback'),
      status: document.getElementById('msg-top5'),
      tableWrap: document.getElementById('tbl-top5-wrap'),
      tbody: document.querySelector('#tbl-top5 tbody'),
      rawBox: document.getElementById('raw-top5-box'),
      raw: document.getElementById('raw-top5'),
    });

    // -------- Panel 2: SQL Query logic --------
    const sqlBox = document.getElementById("sqlBox");
    const sqlStatus = document.getElementById("sqlStatus");
    const jsonOutput = document.getElementById("jsonOutput");
    const sqlButtons = [document.getElementById("btn-run-sql"), document.getElementById("btn-csv")];

    document.getElementById("btn-run-sql").addEventListener("click", () => {
      UI.runSqlInto({
        apiBase: sqlBox.dataset.apiBase, sql: sqlBox.value,
        container: document.getElementById("tableContainer"),
        status: sqlStatus,
        buttons: sqlButtons,
        onResult: data => {
          jsonOutput.textContent = JSON.stringify(data, null, 2);
        },
        onError: err => {
          jsonOutput.textContent = JSON.stringify({ error: err.message }, null, 2);
        },
      });
    });

    document.getElementById("btn-csv").addEventListener("click", () => {
      UI.downloadCsv({ apiBase: sqlBox.dataset.apiBase, sql: sqlBox.value, status: sqlStatus, buttons: sqlButtons });
    });
