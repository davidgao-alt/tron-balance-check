// A "latest" timestamp is always from a stored sample. Never mark a
// historical query, the browser clock or a successful HTTP call as a snapshot.
(() => {
  const pages = {
    "sr.html": "sr", "sr.html#he": "he", "troninc-revenue.html": "revenue",
    "tron-matrix.html": "matrix", "query.html#sql": "wallet", "cmc-usdt.html": "usdt",
  };
  let summary;
  const header = document.querySelector(".page-header > div");
  const badge = document.createElement("div");
  if (header) header.append(badge);
  const feedKey = () => {
    const file = location.pathname.split("/").pop();
    return pages[file + location.hash] || pages[file];
  };

  function update() {
    badge.dataset.feed = feedKey() || "";
    const now = Date.now();
    for (const el of document.querySelectorAll("[data-feed]")) {
      const key = el.dataset.feed;
      if (!key) { el.replaceChildren(); continue; }
      const feed = summary?.feeds[key];
      const sample = Number(document.querySelector(`[data-sampled="${key}"]`)?.dataset.ms);
      const at = sample || feed?.latest;
      const confirmed = feed?.state && feed.state !== "unknown" && now - summary.checkedAt < 12 * 60000;
      const gaps = (feed?.missing || []).filter(t => !(sample >= t && sample < t + feed.hours * 3600000));
      let state = confirmed ? feed.state : "unknown";
      if (confirmed && sample >= feed.due) state = "ok";
      const hint = { stale: "Overdue", late: "Delayed", unknown: "Status unavailable", ok: "" }[state];
      const newer = sample && feed?.latest > sample;
      const expanded = el.querySelector("details")?.open;
      el.className = "feed-time " + state;
      el.innerHTML = (at ? `<span>${newer ? "Showing" : "Latest"} ${UI.timeTag(at)} · ${UI.ago(now-at)}${newer ? " · Newer data available" : ""}</span>` : "") +
        (hint ? `<strong>${hint}</strong>` : "") +
        (gaps.length ? `<details ${expanded ? "open" : ""}><summary>${gaps.length} missing · 7d</summary>` +
          `<div>Scheduled times without a snapshot<div>${gaps.map(UI.timeTag).join("<br>")}</div></div></details>` : "");
    }
  }
  let checking = false;
  async function check() {
    if (checking || document.hidden) return;
    if (!feedKey() && !document.querySelector("[data-feed]:not([data-feed=''])")) return;
    checking = true;
    try {
      const data = await UI.requestJson("/api/snapshot-status", { signal: AbortSignal.timeout(12000) });
      summary = data?.feeds ? data : undefined;
    } catch { summary = undefined; }
    finally { checking = false; update(); }
  }
  window.addEventListener("hashchange", () => { update(); if (!summary) check(); });
  window.addEventListener("zonechange", update);
  window.addEventListener("sample", update);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  setInterval(() => { if (!document.hidden) update(); }, 60000);
  setInterval(check, 300000);
  check();
})();
