// Shared helpers for the dashboard pages: requests with clear error messages,
// status line updates, busy buttons, safe table rendering with readable
// number/time formatting, CSV download, click-to-copy and remembered
// open/closed state of collapsible sections.
(function () {
  const NETWORK_ERROR =
    "Could not reach the server (network error). Check your connection and try again.";

  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // ---------- display formatting (screen only; CSV export keeps raw values) ----------

  const NUMBER_RE = /^-?\d+(?:\.\d+)?$/;
  // Identifiers and columns explicitly holding raw values are shown as stored.
  const AS_IS_FIELD_RE = /(^|_)(id|raw)(_|$)/i;
  const TIMESTAMP_RE =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
  // TRON address, EVM address, or 64-hex transaction hash.
  // Columns stored as percentages (e.g. brokerage 10 = 10%).
  const PERCENT_FIELD_RE = /^(brokerage|voterbrokerage|votespercentage|annualizedrate|pct)$/i;
  const ADDRESS_RE = /^(?:T[1-9A-HJ-NP-Za-km-z]{33}|0x[0-9a-fA-F]{40}|(?:0x)?[0-9a-fA-F]{64})$/;

  // "574869710" → "574,869,710"; "0.900000" → "0.9". Never rounds.
  function formatNumber(text) {
    const negative = text.startsWith("-");
    const [intPart, fraction = ""] = (negative ? text.slice(1) : text).split(".");
    const trimmed = fraction.replace(/0+$/, "");
    return (
      (negative ? "-" : "") +
      intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
      (trimmed ? "." + trimmed : "")
    );
  }

  // Drops the "T", milliseconds and "Z"; labels the zone without converting it.
  // Columns named *hkt* hold Hong Kong wall-clock time even when serialised with "Z".
  function formatTimestamp(field, match) {
    const [, date, time, zone] = match;
    let label = "";
    if (/hkt/i.test(field)) label = "HKT";
    else if (zone === "Z") label = "UTC";
    else if (zone) label = zone;
    else if (/utc/i.test(field)) label = "UTC";
    return `${date} ${time}${label ? " " + label : ""}`;
  }

  // How one value is shown in a table cell: { text, cls, title }.
  function cellView(field, value) {
    if (value === null || value === undefined) return { text: "", cls: "" };
    if (typeof value === "object") {
      const json = JSON.stringify(value);
      return { text: json, cls: "mono clip", title: json };
    }

    const raw = String(value);
    if (NUMBER_RE.test(raw)) {
      let text = AS_IS_FIELD_RE.test(field) ? raw : formatNumber(raw);
      if (PERCENT_FIELD_RE.test(field)) text += "%";
      return { text, cls: "num", title: text === raw ? "" : raw };
    }
    const ts = TIMESTAMP_RE.exec(raw);
    if (ts) return { text: formatTimestamp(field, ts), cls: "", title: raw };
    if (ADDRESS_RE.test(raw)) return { text: raw, cls: "mono copyable", title: "Click to copy" };
    return { text: raw, cls: "" };
  }

  // <td> markup for one value, escaped.
  function td(field, value, extraCls) {
    const view = cellView(field, value);
    const cls = [view.cls, extraCls].filter(Boolean).join(" ");
    return (
      "<td" +
      (cls ? ` class="${cls}"` : "") +
      (view.title ? ` title="${escapeHtml(view.title)}"` : "") +
      `>${escapeHtml(view.text)}</td>`
    );
  }

  // Turns a failed response into a readable message (429, JSON {error}, or HTTP status).
  async function describeError(res) {
    if (res.status === 429 && !(res.headers.get("Content-Type") || "").includes("application/json")) {
      const wait = Number(res.headers.get("Retry-After"));
      return (
        "Too many requests: the server limits how many requests can be made per minute. " +
        (wait > 0 ? `Try again in ${wait}s.` : "Wait a minute and try again.")
      );
    }
    const text = await res.text().catch(() => "");
    try {
      const data = JSON.parse(text);
      if (data && data.error) return String(data.error);
    } catch (_) {
      // not JSON
    }
    return `HTTP ${res.status}${res.statusText ? " " + res.statusText : ""}`;
  }

  async function request(url, options) {
    let res;
    try {
      res = await fetch(url, options);
    } catch (_) {
      throw new Error(NETWORK_ERROR);
    }
    if (!res.ok) throw new Error(await describeError(res));
    return res;
  }

  async function requestJson(url, options) {
    const res = await request(url, options);
    try {
      return await res.json();
    } catch (_) {
      throw new Error("Unexpected response from server (not JSON).");
    }
  }

  async function runSql(sql, apiOrigin = "", timeoutMs = 30000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const data = await requestJson(apiOrigin + "/api/sql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sql }),
        signal: controller.signal,
      });
      if (!data || !Array.isArray(data.fields) || !Array.isArray(data.rows)) {
        throw new Error("Unexpected response from server.");
      }
      return data;
    } catch (err) {
      if (controller.signal.aborted) throw new Error("SQL request timed out. Try again.");
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  const STATUS_KINDS = ["loading", "success", "empty", "error"];

  function setStatus(el, kind, text) {
    if (!el) return;
    el.classList.add("ui-status");
    STATUS_KINDS.forEach((k) => el.classList.remove("ui-status--" + k));
    if (kind) el.classList.add("ui-status--" + kind);
    if (!el.hasAttribute("role")) el.setAttribute("role", "status");
    el.textContent = text;
  }

  function timeNow() {
    return new Date().toLocaleTimeString();
  }

  function rowsSummary(count) {
    if (count === 0) return `No results · ${timeNow()}`;
    return `${count} row${count === 1 ? "" : "s"} · ${timeNow()}`;
  }

  // Disables the buttons while task runs; a click while they are disabled is ignored.
  async function withBusy(buttons, task) {
    const list = buttons instanceof Element ? [buttons] : Array.from(buttons || []);
    if (list.some((b) => b.disabled)) return;
    list.forEach((b) => {
      b.disabled = true;
      b.setAttribute("aria-busy", "true");
    });
    try {
      return await task();
    } finally {
      list.forEach((b) => {
        b.disabled = false;
        b.removeAttribute("aria-busy");
      });
    }
  }

  // Runs task with busy buttons and a loading message; a thrown error goes to the status line.
  function run(opts, task) {
    const { buttons, status, loading = "Loading…", errorPrefix = "Error: ", onError } = opts;
    return withBusy(buttons, async () => {
      setStatus(status, "loading", loading);
      try {
        await task();
      } catch (err) {
        setStatus(status, "error", errorPrefix + err.message);
        if (onError) onError(err);
      }
    });
  }

  // Renders {fields, rows}: one row as a field/value table, several rows as a normal table.
  function renderTable(container, data) {
    const { fields, rows } = data;
    container.classList.toggle("vertical-mode", rows.length === 1);

    if (rows.length === 0) {
      container.innerHTML = "";
      return;
    }

    if (rows.length === 1) {
      const row = rows[0];
      const body = fields
        .map(
          (f) =>
            `<tr><th class="metric-name" scope="row">${escapeHtml(f)}</th>` +
            td(f, row[f], "metric-value") +
            "</tr>"
        )
        .join("");
      container.innerHTML =
        '<table><thead><tr><th class="vertical-header">Metric</th>' +
        '<th class="vertical-header">Value</th></tr></thead>' +
        `<tbody>${body}</tbody></table>`;
      return;
    }

    // Right-align a column's header when every non-empty value in it is a number.
    const numeric = fields.map((f) =>
      rows.every((row) => row[f] === null || row[f] === undefined || NUMBER_RE.test(String(row[f])))
    );
    const head = fields
      .map((f, i) => `<th${numeric[i] ? ' class="num"' : ""}>${escapeHtml(f)}</th>`)
      .join("");
    const body = rows
      .map((row) => "<tr>" + fields.map((f) => td(f, row[f])).join("") + "</tr>")
      .join("");
    container.innerHTML = `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }

  // Runs a SQL query and renders the result; on failure the old result is cleared.
  function runSqlInto({ sql, container, status, buttons, onResult, onError, apiOrigin }) {
    if (!sql.trim()) {
      setStatus(status, "error", "Please enter a SQL query.");
      return Promise.resolve();
    }
    return run(
      {
        buttons,
        status,
        onError: (err) => {
          container.classList.remove("vertical-mode");
          container.innerHTML = "";
          if (onError) onError(err);
        },
      },
      async () => {
        const data = await runSql(sql, apiOrigin);
        renderTable(container, data);
        setStatus(status, data.rows.length ? "success" : "empty", rowsSummary(data.rows.length));
        if (onResult) onResult(data);
      }
    );
  }

  // Downloads /api/sql-csv as a file; errors stay on the page instead of navigating away.
  function downloadCsv({ sql, status, buttons, apiOrigin = "" }) {
    if (!sql.trim()) {
      setStatus(status, "error", "Please enter a SQL query.");
      return Promise.resolve();
    }
    return run(
      { buttons, status, loading: "Preparing CSV…", errorPrefix: "CSV download failed: " },
      async () => {
        const res = await request(apiOrigin + "/api/sql-csv", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sql })
        });
        const blob = await res.blob();
        const match = /filename="?([^";]+)"?/.exec(res.headers.get("Content-Disposition") || "");
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = match ? match[1] : "query_result.csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus(status, "success", `CSV downloaded · ${timeNow()}`);
      }
    );
  }

  // ---------- sTRX Top5 form (index.html and query.html) ----------

  function setupTop5({ form, date, lookback, status, tableWrap, tbody, rawBox, raw }) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();

      const url =
        `/api/top5?date=${encodeURIComponent(date.value.trim())}` +
        `&lookback=${encodeURIComponent(lookback.value.trim())}`;
      const hideResult = () => {
        tableWrap.style.display = "none";
        rawBox.style.display = "none";
        tbody.innerHTML = "";
      };

      run({ buttons: form.querySelector("button"), status, onError: hideResult }, async () => {
        const j = await requestJson(url);

        tbody.innerHTML = j.data
          .map(
            (row) =>
              "<tr>" +
              `<td>${escapeHtml(row.time_utc)}</td>` +
              `<td>${escapeHtml(row.type)}</td>` +
              `<td><a class="mono" href="https://tronscan.org/#/transaction/${escapeHtml(row.txid)}"` +
              ` title="${escapeHtml(row.txid)}" target="_blank" rel="noreferrer">` +
              `${escapeHtml(row.txid.slice(0, 12))}…</a></td>` +
              td("TRX", row.TRX) +
              td("sTRX", row.sTRX) +
              td("ratio", row.ratio) +
              "</tr>"
          )
          .join("");
        tableWrap.style.display = "block";
        raw.textContent = JSON.stringify(j, null, 2);
        rawBox.style.display = "block";
        setStatus(status, j.count ? "success" : "empty", `date=${j.date}, lookback=${j.lookback}h, count=${j.count}`);
      });
    });
  }

  // ---------- click-to-copy ----------

  document.addEventListener("click", (e) => {
    const el = e.target.closest && e.target.closest(".copyable");
    if (!el || !navigator.clipboard) return;
    if (String(window.getSelection())) return; // the user is selecting text
    navigator.clipboard.writeText(el.dataset.copy || el.textContent.trim()).then(() => {
      el.classList.add("copied");
      setTimeout(() => el.classList.remove("copied"), 1200);
    });
  });

  // ---------- snapshot time and freshness ----------

  const pad2 = (n) => String(n).padStart(2, "0");

  // Date → "YYYY-MM-DD HH:mm" in the given UTC offset (hours).
  function wallClock(date, offsetHours) {
    const t = new Date(date.getTime() + offsetHours * 3600 * 1000);
    return (
      `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())} ` +
      `${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`
    );
  }

  // UTC timestamp → "2026-11-26 20:01 HKT · 12:01 UTC" ("" if not a date).
  function formatHktUtc(value) {
    const d = value instanceof Date ? value : new Date(value);
    if (value == null || isNaN(d.getTime())) return "";
    return `${wallClock(d, 8)} HKT · ${wallClock(d, 0).slice(11)} UTC`;
  }

  function ago(ms) {
    const min = Math.max(0, Math.round(ms / 60000));
    if (min < 1) return "just now";
    if (min < 60) return `${min} min ago`;
    const h = Math.floor(min / 60);
    if (h < 48) return `${h}h ${min % 60 ? (min % 60) + "m " : ""}ago`;
    return `${Math.floor(h / 24)} days ago`;
  }

  // Fills a .freshness badge: "Updated 35 min ago", amber once older than staleHours.
  function setFreshness(el, value, staleHours) {
    if (!el) return;
    const d = new Date(value);
    if (value == null || isNaN(d.getTime())) {
      el.hidden = true;
      return;
    }
    const age = Date.now() - d.getTime();
    const stale = age > staleHours * 3600 * 1000;
    el.hidden = false;
    el.classList.add("freshness");
    el.classList.toggle("freshness--stale", stale);
    el.textContent = `Updated ${ago(age)}`;
    el.title =
      `Snapshot ${formatHktUtc(d)}` +
      (stale ? `\nOlder than expected (snapshots normally arrive within ${staleHours}h).` : "");
  }

  // One KPI tile; value may carry a unit shown smaller after it.
  function kpi(label, value, sub, unit) {
    return (
      '<div class="kpi">' +
      `<div class="kpi-label">${escapeHtml(label)}</div>` +
      `<div class="kpi-value">${escapeHtml(value)}` +
      (unit ? ` <span class="kpi-unit">${escapeHtml(unit)}</span>` : "") +
      "</div>" +
      (sub ? `<div class="kpi-sub">${escapeHtml(sub)}</div>` : "") +
      "</div>"
    );
  }

  // ---------- site navigation (one bar on every page) ----------

  // The dashboards run on three Render services; pages on another service are linked absolutely
  // so their /api calls reach the right database.
  const HOSTS = {
    sr: "tronscan-sr-metrics.onrender.com",
    wallet: "troninc-wallet-event-query.onrender.com",
    mstr: "mstr-sharplink-snapshot.onrender.com",
  };

  const NAV = [
    {
      group: "TRON",
      items: [
        { label: "SR Metrics", host: "sr", path: "sr.html" },
        { label: "HE Votes", host: "sr", path: "sr.html#he" },
        { label: "Revenue Wallet", host: "sr", path: "troninc-revenue.html" },
        { label: "Tron Matrix", host: "sr", path: "tron-matrix.html" },
      ],
    },
    {
      group: "sTRX",
      items: [
        { label: "On-chain Activity", host: "wallet", path: "query.html" },
        { label: "Wallet Snapshots", host: "wallet", path: "query.html#sql" },
      ],
    },
    {
      group: "Treasury",
      items: [
        { label: "MSTR & SharpLink", host: "mstr", path: "mstr-sharplink-view.html" },
        { label: "USDT Supply", host: "sr", path: "cmc-usdt.html" },
      ],
    },
  ];

  // Relative link on the same service (and on localhost); absolute link to another service.
  function navHref(item) {
    const here = location.hostname;
    const target = HOSTS[item.host];
    const onRender = Object.values(HOSTS).includes(here);
    return onRender && here !== target ? `https://${target}/${item.path}` : item.path;
  }

  function currentFile() {
    return location.pathname.split("/").pop() || "index.html";
  }

  // Exact page + hash first (sr.html#he), then the page itself (tron-matrix.html#sql).
  function activeItem() {
    const file = currentFile();
    const all = NAV.flatMap((g) => g.items);
    return (
      all.find((i) => i.path === file + location.hash) ||
      all.find((i) => i.path === file)
    );
  }

  function markActive(nav) {
    const active = activeItem();
    nav.querySelectorAll("a[data-path]").forEach((a) => {
      const on = Boolean(active) && a.dataset.path === active.path;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  function mountNav() {
    if (document.querySelector(".site-nav")) return;
    const groups = NAV.map(
      (g) =>
        '<div class="site-nav-group">' +
        `<span class="site-nav-label">${escapeHtml(g.group)}</span>` +
        g.items
          .map(
            (i) =>
              `<a class="site-nav-link" data-path="${escapeHtml(i.path)}" href="${escapeHtml(navHref(i))}">` +
              `${escapeHtml(i.label)}</a>`
          )
          .join("") +
        "</div>"
    ).join("");

    const nav = document.createElement("header");
    nav.className = "site-nav";
    nav.innerHTML =
      '<div class="site-nav-inner">' +
      '<a class="site-brand" href="./">TRON Dashboards</a>' +
      '<button type="button" class="site-nav-toggle" aria-expanded="false" aria-controls="site-nav-menu">Menu</button>' +
      `<nav class="site-nav-menu" id="site-nav-menu" aria-label="Dashboards">${groups}</nav>` +
      "</div>";
    document.body.prepend(nav);

    const toggle = nav.querySelector(".site-nav-toggle");
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    markActive(nav);
    window.addEventListener("hashchange", () => markActive(nav));
  }

  // ---------- collapsible sections remember open/closed ----------

  // <details data-remember="name"> keeps its state per page in localStorage.
  function rememberDetails() {
    document.querySelectorAll("details[data-remember]").forEach((el) => {
      const key = `ui:${location.pathname}:${el.dataset.remember}`;
      try {
        const saved = localStorage.getItem(key);
        if (saved !== null) el.open = saved === "open";
      } catch (_) {
        // storage unavailable: keep the default
      }
      el.addEventListener("toggle", () => {
        try {
          localStorage.setItem(key, el.open ? "open" : "closed");
        } catch (_) {
          // ignore
        }
      });
    });
  }

  function onReady() {
    mountNav();
    rememberDetails();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onReady);
  } else {
    onReady();
  }

  window.UI = {
    escapeHtml,
    formatNumber,
    td,
    requestJson,
    runSql,
    setStatus,
    rowsSummary,
    timeNow,
    run,
    runSqlInto,
    downloadCsv,
    setupTop5,
    kpi,
    formatHktUtc,
    setFreshness,
    NAV,
    navHref,
  };
})();
