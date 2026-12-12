// One card per dashboard, grouped like the navigation bar (links come from UI.NAV).
const DESCRIPTIONS = {
  "sr.html": "Votes, vote share, brokerage and claimable TRX rewards by Super Representative.",
  "sr.html#he": "HE votes per candidate and their share of each candidate's total votes.",
  "troninc-revenue.html": "Available and staked TRX, sTRX, rewards, energy and bandwidth of the revenue wallet.",
  "tron-matrix.html": "Account status, TRX balances, staking, SR rank and votes of the Tron Matrix wallet.",
  "query.html": "The last five sTRX deposits or withdrawals before 00:00 UTC on a chosen date.",
  "query.html#sql": "Hourly wallet valuations: read-only SQL queries and CSV export.",
  "mstr-sharplink-view.html": "Hourly MSTR and SBET prices, BTC / ETH holdings and mNAV.",
  "cmc-usdt.html": "Daily USDT circulating and total supply from CoinMarketCap.",
};

// Decorative line icons for the existing directory links.
const ICONS = {
  "sr.html": "M3 6h18v5H3zM3 15h18v5H3zM6 8.5h1m-1 9h1M11 8.5h6m-6 9h6",
  "sr.html#he": "M6 13H3l-1 7h20l-1-7h-3M5 16h14M5 8l7-6 7 6-7 7zM9.5 8l2 2 3-3",
  "troninc-revenue.html": "M20 10V7H5a2 2 0 0 1-.5-4H17v4M3 5v13a2 2 0 0 0 2 2h15v-4M22 11h-6a2.5 2.5 0 0 0 0 5h6zM17 13.5h.1",
  "tron-matrix.html": "M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5v5",
  "query.html": "M2 13h4l4-10 4 18 4-12 2 4h2",
  "query.html#sql": "M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2",
  "mstr-sharplink-view.html": "M5 6v12M3 9h4v6H3zM12 2v19M10 5h4v9h-4zM19 9v13m-2-10h4v7h-4z",
  "cmc-usdt.html": "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M8.5 8.5h7m-3.5 0V17M6.5 12c0 2 11 2 11 0",
};

document.getElementById("directory").innerHTML = UI.NAV.map(
  (group) =>
    '<section class="card">' +
    `<h2 class="card-title">${UI.escapeHtml(group.group)}</h2>` +
    '<div class="directory">' +
    group.items
      .map(
        (item) =>
          `<a href="${UI.escapeHtml(UI.navHref(item))}">` +
          `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" ` +
          `stroke-linejoin="round" stroke-linecap="round"><path d="${ICONS[item.path]}"/></svg>` +
          `<strong>${UI.escapeHtml(item.label)}</strong>` +
          `<span>${UI.escapeHtml(DESCRIPTIONS[item.path] || "")}</span></a>`
      )
      .join("") +
    "</div></section>"
).join("");
