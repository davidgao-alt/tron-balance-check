---
title: "TRON Snapshot Dashboards"
author: "davidgao-alt/tron-balance-check"
date: "2026-12-06"
lang: en-US
---

# TRON wallets and SRs

| Page | Snapshot data |
| :--- | :--- |
| [Tron Matrix](https://tronscan-sr-metrics.onrender.com/tron-matrix.html#overview) · [History & SQL](https://tronscan-sr-metrics.onrender.com/tron-matrix.html#sql) | Account status, TRX balances and staking. SR rank and votes appear once witness data is available. |
| [SR Metrics](https://tronscan-sr-metrics.onrender.com/sr.html) | The 27 most recent SR records by default, with votes, vote share, brokerage and claimable TRX rewards. |
| [Tron Inc. Revenue Wallet](https://tronscan-sr-metrics.onrender.com/troninc-revenue.html) | Available and staked TRX, sTRX, rewards, energy and bandwidth. |

All three update every two hours and use Hong Kong time for date filters. Tron Matrix and SR Metrics share the `sr_snapshots` table.

Tron Matrix history shows 16 SR fields from the most recent snapshot taken at or after 07:00 and before 09:00 Hong Kong time. Selecting dates searches that same window on each day.

# sTRX activity and wallet history

- [On-chain sTRX Activity](https://tronscan-sr-metrics.onrender.com/query.html) shows the last five deposits or withdrawals before 00:00 UTC on the selected date.
- [Wallet Snapshots](https://tronscan-sr-metrics.onrender.com/query.html#sql) shows hourly valuations from `wallet-snapshot-cron`. Open **Schema** for the snapshot and token columns and their join key. Query results can be downloaded as CSV.

# Treasury and token supply

- [MSTR & SharpLink](https://tronscan-sr-metrics.onrender.com/mstr-sharplink-view.html) shows hourly share prices, Strategy’s BTC holdings and SharpLink’s ETH holdings. Use **Run** to query either history or **Download CSV** to export the current query. **Refresh** requires the owner password to write new snapshots.
- [CMC USDT supply](https://tronscan-sr-metrics.onrender.com/cmc-usdt.html) shows daily circulating and total supply from CoinMarketCap. Filter snapshots by UTC date, run a custom SQL query or download a CSV.
