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
  const PERCENT_FIELD_RE = /^(brokerage|voterbrokerage|votespercentage|annualizedrate|producedefficiency|pct)$/i;
  const decimalDisplay = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

  const readPref = (key, fallback) => {
    try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
  };
  const savePref = (key, value) => {
    try { localStorage.setItem(key, value); } catch { /* session only */ }
  };
  let zone = readPref("ui:zone", "HKT") === "UTC" ? "UTC" : "HKT";
  let theme = readPref("ui:theme", "dark");
  if (document.documentElement) document.documentElement.dataset.theme = theme;

  function timestamp(value) {
    const ms = new Date(value).getTime();
    if (value == null || !Number.isFinite(ms)) return "—";
    return wallClock(new Date(ms), zone === "HKT" ? 8 : 0) + ":" + pad2(new Date(ms).getUTCSeconds()) + " " + zone;
  }
  function timeTag(value) {
    const ms = new Date(value).getTime();
    if (value == null || !Number.isFinite(ms)) return "—";
    return `<time data-ms="${ms}" datetime="${new Date(ms).toISOString()}">${timestamp(ms)}</time>`;
  }

  // Historical HKT columns store wall time, including when pg serializes them with a Z.
  function cellView(field, value, preserveZone = false) {
    if (value == null) return { text: "—", cls: "missing" };
    if (typeof value === "object") {
      const json = JSON.stringify(value);
      return { text: json, cls: "mono clip", title: json };
    }
    const raw = String(value);
    if (NUMBER_RE.test(raw)) {
      if (AS_IS_FIELD_RE.test(field)) return { text: raw, cls: "num" };
      const percent = PERCENT_FIELD_RE.test(field);
      const full = formatNumber(raw);
      let text = full;
      if (percent || /^(?:total_assets_usd|value_usd|circulating_supply|total_supply)$/i.test(field)) {
        text = decimalDisplay.format(raw) + (percent ? "%" : "");
      }
      else if ((full.split(".")[1] || "").length > 6) text = full.split(".")[0] + "." + full.split(".")[1].slice(0, 6) + "…";
      return { text, cls: "num", title: raw, exact: full + (percent ? "%" : "") };
    }
    const ts = TIMESTAMP_RE.exec(raw);
    if (ts) {
      const [, day, clock, suffix] = ts;
      if (preserveZone && /(?:hkt|utc)$/i.test(field)) {
        const zoneName = /hkt$/i.test(field) ? "HKT" : suffix && suffix !== "Z" ? suffix : "UTC";
        return { text: `${day} ${clock} ${zoneName}`, cls: "stamp", title: raw };
      }
      const offset = /hkt/i.test(field) ? "+08:00" : suffix || (/utc/i.test(field) ? "Z" : "");
      const ms = offset ? Date.parse(day + "T" + clock + offset) : NaN;
      if (Number.isFinite(ms)) return { text: timestamp(ms), ms, cls: "stamp", title: raw };
    }
    if (ADDRESS_RE.test(raw)) return { text: raw, cls: "mono copyable", title: "Click to copy" };
    return { text: raw, cls: "" };
  }

  function cellContent(view, full = false) {
    if (view.ms != null) return timeTag(view.ms);
    if (!full && view.exact && (view.compact || view.text !== view.exact)) {
      const short = view.compact ? ` data-short="${escapeHtml(view.compact)}"` : "";
      return `<button type="button" class="precision"${short} aria-pressed="false" data-other="${escapeHtml(view.exact)}" title="Show full precision">${escapeHtml(view.text)}</button>`;
    }
    return escapeHtml(full && view.exact ? view.exact : view.text);
  }

  document.addEventListener("click", e => {
    const button = e.target.closest?.(".precision");
    if (!button) return;
    const prev = button.textContent;
    button.textContent = button.dataset.other;
    button.dataset.other = prev;
    const open = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(open));
    button.title = open ? "Show compact number" : "Show full precision";

    // A wider value can extend beyond the phone screen or behind the sticky
    // first column. Move only the results scroller, never the page.
    const grid = open && button.closest(".scroll-grid");
    if (grid && grid.scrollWidth > grid.clientWidth) {
      const pinned = button.closest("tr")?.querySelector(".identity");
      const bounds = grid.getBoundingClientRect();
      const start = pinned && !pinned.contains(button) ? pinned.getBoundingClientRect().right : bounds.left;
      const { left, right } = button.getBoundingClientRect();
      if (right > bounds.right - 5) grid.scrollLeft += Math.ceil(right - bounds.right) + 5;
      else if (left < start + 5) grid.scrollLeft -= Math.ceil(start - left) + 5;
    }
  });

  function td(field, value, extraCls) {
    const view = cellView(field, value, extraCls === "metric-value");
    const cls = [view.cls, extraCls].filter(Boolean).join(" ");
    return `<td class="${cls}" title="${escapeHtml(view.title)}">${cellContent(view)}</td>`;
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
    const res = await request(url, options || { signal: AbortSignal.timeout(35000) });
    try {
      return await res.json();
    } catch (_) {
      throw new Error("Unexpected response from server (not JSON).");
    }
  }

  async function runSql(sql, apiBase = "/api", timeoutMs = 30000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const data = await requestJson(apiBase + "/sql", {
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

  function rowsSummary(count) {
    if (count === 0) return "No results";
    return `${count} row${count === 1 ? "" : "s"}`;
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

  // Keep the successful, unformatted result in this page's memory only.
  // A subsequent editor change, sort or cron run cannot change its export.
  const results = new WeakMap();

  function runSqlInto({ sql, container, status, buttons, onResult, onError, apiBase, preset, editor }) {
    if (!sql.trim()) {
      setStatus(status, "error", "Please enter a SQL query.");
      return Promise.resolve();
    }
    return run({
      buttons, status, onError: err => {
        if (results.has(container)) status.textContent += " Showing the previous result.";
        if (onError) onError(err);
      }
    }, async () => {
      const data = await runSql(sql, apiBase);
      UI.renderTable(container, data, preset);
      results.set(container, data);
      setStatus(status, data.rows.length ? "success" : "empty", rowsSummary(data.rows.length));
      if (editor) {
        const hint = editor.closest(".sql-workspace")?.querySelector(".edit-hint");
        if (hint) {
          editor.oninput = () => { hint.hidden = editor.value === sql; };
          editor.oninput();
        }
      }
      if (onResult) onResult(data);
    });
  }

  function resultCsv({ fields, rows }) {
    return [fields.map(csvCell).join(","), ...rows.map(row => fields.map(k => csvCell(row[k])).join(","))].join("\r\n");
  }

  async function downloadCsv(panel) {
    const { container, status, buttons } = panel;
    if (!results.has(container)) await runSqlInto(panel);
    const data = results.get(container);
    if (!data) return;
    return run({ buttons, status, loading: "Preparing CSV…", errorPrefix: "CSV download failed: " }, async () => {
      const blob = new Blob([resultCsv(data)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "query_result.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(status, "success", `Exported last result · ${rowsSummary(data.rows.length)}`);
    });
  }

  // ---------- sTRX Top5 form ----------

  function setupTop5({ form, date, lookback, status, tableWrap, rawBox, raw }) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();

      const url =
        `/api/top5?date=${encodeURIComponent(date.value.trim())}` +
        `&lookback=${encodeURIComponent(lookback.value.trim())}`;
      const hideResult = () => {
        tableWrap.style.display = "none";
        rawBox.style.display = "none";
        tableWrap.replaceChildren();
      };

      run({ buttons: form.querySelector("button"), status, onError: hideResult }, async () => {
        const j = await requestJson(url);

        UI.renderTable(tableWrap, { fields: ["time_utc", "type", "txid", "TRX", "sTRX", "ratio"], rows: j.data }, "activity");

        tableWrap.style.display = "block";
        raw.textContent = JSON.stringify(j, null, 2);
        rawBox.style.display = "block";
        setStatus(status, j.count ? "success" : "empty", `${j.count} events · ${j.lookback}h before ${j.date} 00:00 UTC`);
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
    }).catch(() => {});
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

  function ago(ms) {
    const min = Math.max(0, Math.round(ms / 60000));
    if (min < 1) return "just now";
    if (min < 60) return `${min} min ago`;
    const h = Math.floor(min / 60);
    if (h < 48) return `${h}h ${min % 60 ? (min % 60) + "m " : ""}ago`;
    return `${Math.floor(h / 24)} days ago`;
  }

  function sample(el, key, value) {
    el.dataset.sampled = key;
    el.dataset.ms = String(value ? Date.parse(value) : 0);
    window.dispatchEvent(new Event("sample"));
  }

  // One KPI tile; value may carry a unit shown smaller after it.
  function kpi(label, value, sub, unit, exact) {
    const full = exact == null ? null : NUMBER_RE.test(String(exact)) ? formatNumber(String(exact)) : String(exact);
    const display = full != null && full !== value ? cellContent({ text: value, exact: full }) : escapeHtml(value);
    return (
      '<div class="kpi">' +
      `<div class="kpi-label">${escapeHtml(label)}</div>` +
      `<div class="kpi-value">${display}` +
      (unit ? ` <span class="kpi-unit">${escapeHtml(unit)}</span>` : "") +
      "</div>" +
      (sub ? `<div class="kpi-sub">${escapeHtml(sub)}</div>` : "") +
      "</div>"
    );
  }

  // ---------- site navigation (one bar on every page) ----------

  // Keep links from the legacy Render hosts pointing to the unified SR Web.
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
        { label: "On-chain Activity", host: "sr", path: "query.html" },
        { label: "Wallet Snapshots", host: "sr", path: "query.html#sql" },
      ],
    },
    {
      group: "Treasury",
      items: [
        { label: "MSTR & SharpLink", host: "sr", path: "mstr-sharplink-view.html" },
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
      '<a class="site-brand" href="./"><img src="assets/snapshot.svg" width="36" height="36" alt="">' +
      '<span>Tron Snapshot <span>Dashboards</span></span></a>' +
      '<button type="button" class="site-nav-toggle" aria-expanded="false" aria-controls="site-nav-menu">Menu</button>' +
      `<nav class="site-nav-menu" id="site-nav-menu" aria-label="Dashboards">${groups}</nav>` +
      '<div class="preferences"><button class="zone" title="Change display time zone. Filters keep their labeled time zone." type="button"></button>' +
      '<button type="button" class="theme"></button></div></div>';
    document.body.prepend(nav);
    const clock = nav.querySelector(".zone");
    const appearance = nav.querySelector(".theme");
    clock.textContent = zone;
    clock.onclick = () => {
      zone = zone === "HKT" ? "UTC" : "HKT";
      clock.textContent = zone;
      savePref("ui:zone", zone);
      document.querySelectorAll("time[data-ms]").forEach(el => el.textContent = timestamp(Number(el.dataset.ms)));
      window.dispatchEvent(new Event("zonechange"));
    };
    function paint() {
      document.documentElement.dataset.theme = theme;
      const icons = {
        light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
        dark: '<path d="M21 14A9.2 9.2 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z"/>',
        system: '<rect x="2" y="4" width="20" height="14" rx="3"/><path d="M8 21h8m-4-3v3"/>',
      };
      appearance.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" ' +
        'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
        (icons[theme] || icons.system) + '</svg>';
      appearance.title = `Theme: ${theme}. Switch theme`;
      appearance.setAttribute("aria-label", appearance.title);
    }
    appearance.onclick = () => {
      theme = theme === "system" ? "light" : theme === "light" ? "dark" : "system";
      savePref("ui:theme", theme);
      paint();
    };
    paint();

    const toggle = nav.querySelector(".site-nav-toggle");
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    markActive(nav);
    window.addEventListener("hashchange", () => markActive(nav));
    nav.querySelector("nav").addEventListener("click", () => {
      nav.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    });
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

  function mountFooter() {
    const footer = document.createElement("footer");
    footer.className = "site-footer";
    footer.innerHTML =
      '<span>Developed by <strong>David Gao</strong></span>' +
      `<span>© ${new Date().getFullYear()} TRON. All rights reserved.</span>`;
    document.body.append(footer);
  }

  function onReady() {
    mountNav();
    mountFooter();
    document.querySelectorAll("button").forEach(b => {
      if (b.textContent.includes("Download CSV")) b.title = "Download the last query result in SQL order. Run edits first.";
    });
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
    run,
    runSqlInto,
    downloadCsv,
    setupTop5,
    kpi,
    sample, cellView, cellContent, timestamp, timeTag, ago, resultCsv,
    NAV,
    navHref,
  };
})();
