// Sorting, disclosure and pagination are presentation only. Raw fields and their
// original positions stay intact, including numeric strings wider than 53 bits.
(() => {
  const esc = UI.escapeHtml;
  const decimal = /^([+-]?)(\d+)(?:\.(\d+))?$/;
  const captions = {
    id: "ID", address: "Address", source: "Source", realtimeranking: "Rank", name: "Representative", realtimevotes: "Votes", votespercentage: "Vote share",
    changevotes: "Vote change", brokerage: "Fee", annualizedrate: "Annual rate", claimable_trx: "Claimable TRX",
    candidate_ranking: "Rank", candidate_name: "Candidate", he_votes: "HE votes", candidate_total_votes: "Total votes",
    pct: "Vote share", snapshot_time_hkt: "Snapshot", snapshot_utc: "Snapshot", captured_at: "Snapshot",
    trx_available: "Available TRX", trx_staked: "Staked TRX", trx_total: "Total TRX", total_assets_usd: "Assets (USD)",
    claimable_reward_trx: "Rewards", circulating_supply: "Circulating supply", total_supply: "Total supply",
    cmc_updated_utc: "CMC update", time_utc: "Time", type: "Event", txid: "Transaction", ratio: "TRX / sTRX",
    token: "Token", token_name: "Name", balance: "Balance", value_usd: "Value (USD)", price_usd: "Price (USD)",
  };
  // Compact tables can hide columns on phones because the row details include every field.
  const presets = {
    sr: ["realtimeranking", "name", "realtimevotes", "votespercentage", "changevotes", "brokerage", "annualizedrate", "claimable_trx"],
    he: ["candidate_ranking", "candidate_name", "he_votes", "candidate_total_votes", "pct"],
    wallet: ["captured_at", "id", "total_assets_usd", "address", "source"],
    supply: ["snapshot_utc", "circulating_supply", "total_supply", "cmc_updated_utc", "id"],
    revenue: ["snapshot_time_hkt", "trx_total", "total_assets_usd", "trx_available", "trx_staked", "claimable_reward_trx", "id"],
    activity: ["time_utc", "type", "sTRX", "TRX", "ratio", "txid"],
    assets: ["token", "balance", "value_usd", "price_usd", "token_name", "type"],
    matrix: ["timestamphkt", "realtimeranking", "realtimevotes", "changevotes", "brokerage", "claimable_trx"],
  };
  const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const cmp = (a, b) => a > b ? 1 : a < b ? -1 : 0;
  function compare(a, b) {
    const x = decimal.exec(a), y = decimal.exec(b);
    if (!x || !y) return collator.compare(String(a), String(b));
    const whole = cmp(BigInt(x[1] + x[2]), BigInt(y[1] + y[2]));
    if (whole) return whole;
    const fx = (x[3] || "").replace(/0+$/, ""), fy = (y[3] || "").replace(/0+$/, "");
    const sx = x[1] === "-" ? -1 : 1, sy = y[1] === "-" ? -1 : 1;
    if (sx !== sy) return fx || fy ? sx : 0;
    return sx * cmp(fx, fy);
  }

  function sortIcon(order) {
    const path = order ? "M2.5 8.5 6 5l3.5 3.5" : "M3 5l3-3 3 3M3 9l3 3 3-3";
    return `<svg class="sort-icon" aria-hidden="true" width="12" height="14" viewBox="0 0 12 14"><path d="${path}"/></svg>`;
  }

  const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
  const pageSize = 50;
  function render(container, data, preset) {
    const { fields, rows } = data;
    const columns = presets[preset]?.filter(key => fields.includes(key)) || fields;
    const ranking = preset === "sr" || preset === "he";
    const keyColumn = ranking ? 1 : 0;
    const vertical = rows.length === 1 && preset !== "activity";
    const numbers = new Set(columns.filter(key => rows.every(r => r[key] == null || decimal.test(r[key]))));
    const share = preset === "sr" ? "votespercentage" : "pct";
    const peak = ranking ? Math.max(1, ...rows.map(r => Number(r[share]) || 0)) : 0;
    let sort = ranking ? columns[0] : null;
    let direction = 1, start = 0;
    const expanded = container.hasAttribute("data-flat-rows") ? null : new Set();
    container.classList.toggle("vertical-mode", vertical);
    container.dataset.layout = preset || "query";
    container.replaceChildren();
    if (!rows.length) return;
    if (vertical) {
      container.innerHTML = '<table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody>' +
        fields.map(k => `<tr><th class="metric-name" scope="row">${esc(k)}</th>${UI.td(k, rows[0][k])}</tr>`).join("") +
        "</tbody></table>";
      return;
    }
    const scroll = document.createElement("div");
    scroll.className = "scroll-grid";
    scroll.tabIndex = 0;
    scroll.setAttribute("role", "region");
    scroll.setAttribute("aria-label", "Results");
    const table = document.createElement("table");
    table.className = "grid-table";
    if (preset && expanded) table.classList.add("compact");
    scroll.append(table);
    const pager = document.createElement("div");
    pager.className = "pager";
    container.append(scroll, pager);
    const ordered = rows.map((_, i) => i);
    function cell(row, key, index, id) {
      const value = row[key];
      const view = UI.cellView(key, value, !preset);
      if (preset === "supply" && key.endsWith("_supply") && view.exact) view.compact = compact.format(value);
      let html = UI.cellContent(view);
      let cls = view.cls;
      if (preset === "activity" && key === "txid" && value) {
        html = `<a target="_blank" rel="noreferrer" href="https://tronscan.org/#/transaction/${encodeURIComponent(value)}">${esc(value.slice(0,12))}… ↗</a>`;
        cls = "mono";
      } else if (ranking && key === share && value != null) {
        html = `<span class="share"><meter max="${peak}" value="${Number(value)}" aria-hidden="true"></meter>${html}</span>`;
      } else if (key === "changevotes" && value != null) {
        const sign = Math.sign(Number(value));
        cls += sign > 0 ? " gain" : sign < 0 ? " loss" : " flat";
        if (sign > 0) html = "+" + html;
      }
      if (index === keyColumn) {
        cls += " identity";
        if (expanded) {
          html = `<button type="button" class="reveal" data-row="${id}" aria-label="Details for row ${id + 1}" aria-expanded="${expanded.has(id)}"><span aria-hidden="true">›</span></button>` + html;
        }
      }
      return `<td class="${cls}"${view.title ? ` title="${esc(view.title)}"` : ""}>${html}</td>`;
    }
    function draw() {
      const head = columns.map((key, i) => {
        const caption = preset ? (key === "type" && preset === "assets" ? "Type" : captions[key] || key) : key;
        const order = sort === key ? (direction === 1 ? "ascending" : "descending") : "";
        return `<th scope="col" class="${numbers.has(key) ? "num" : ""}${i === keyColumn ? " identity" : ""}"${order ? ` aria-sort="${order}"` : ""}>` +
          `<button class="sort" type="button" title="Sort by ${esc(key)}" data-sort="${i}">${esc(caption)}${sortIcon(order)}</button></th>`;
      }).join("");
      const body = ordered.slice(start, start + pageSize).map(id => {
        const row = rows[id];
        const main = "<tr>" + columns.map((key, index) => cell(row, key, index, id)).join("") + "</tr>";
        if (!expanded?.has(id)) return main;
        const details = fields.map(key => {
          const value = row[key];
          const view = UI.cellView(key, value, true);
          const link = preset === "activity" && key === "txid" ? ` <a href="https://tronscan.org/#/transaction/${encodeURIComponent(value)}" target="_blank" rel="noreferrer">Tronscan ↗</a>` : "";
          return `<div><dt>${esc(key)}</dt><dd class="${view.cls}">${UI.cellContent(view, true)}${link}</dd></div>`;
        }).join("");
        return main + `<tr class="disclosure"><td colspan="${columns.length}"><dl>${details}</dl></td></tr>`;
      }).join("");
      table.innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
      pager.hidden = rows.length <= pageSize;
      if (!pager.hidden) pager.innerHTML =
        `<span>${start+1}–${Math.min(start+pageSize, rows.length)} of ${rows.length}</span>` +
        `<button type="button" data-step="-1" ${start ? "" : "disabled"}>Previous</button>` +
        `<button type="button" data-step="1" ${start + pageSize < rows.length ? "" : "disabled"}>Next</button>`;
    }
    function sortRows() {
      ordered.sort((a, b) => {
        const x = rows[a][sort], y = rows[b][sort];
        if (x == null || y == null) return (x == null) - (y == null) || a - b;
        return compare(x, y) * direction || a - b;
      });
    }
    if (sort) sortRows();
    draw();
    table.onclick = event => {
      const button = event.target.closest(expanded ? "[data-sort], [data-row]" : "[data-sort]");
      if (!button) return;
      const { sort: index, row } = button.dataset;
      if (index != null) {
        const key = columns[Number(index)];
        direction = sort === key ? -direction : numbers.has(key) ? -1 : 1;
        sort = key;
        sortRows();
        start = 0;
        scroll.scrollTop = 0;
      } else {
        const id = Number(row);
        if (expanded.has(id)) expanded.delete(id);
        else expanded.add(id);
      }
      draw();
      table.querySelector(index != null ? `[data-sort="${index}"]` : `[data-row="${row}"]`)?.focus({ preventScroll: true });
    };
    pager.onclick = event => {
      const step = event.target.closest("[data-step]")?.dataset.step;
      if (!step) return;
      start += Number(step) * pageSize;
      draw();
      scroll.scrollTop = 0;
    };
  }
  UI.renderTable = render;
})();
