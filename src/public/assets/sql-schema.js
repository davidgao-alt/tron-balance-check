(() => {
  // Public column names and PostgreSQL types verified on 2026-11-28.
  // This release reference is available while the live permission check runs.
  const publishedColumns = {
    cmc_usdt_supply_snapshots: [
      ["id", "bigint"],
      ["cmc_id", "integer"],
      ["name", "text"],
      ["last_updated", "timestamp with time zone"],
      ["circulating_supply", "numeric(30,8)"],
      ["total_supply", "numeric(30,8)"],
      ["inserted_at", "timestamp with time zone"],
    ],
    he_vote_snapshots: [
      ["id", "bigint"],
      ["snapshot_time_utc", "timestamp with time zone"],
      ["candidate_name", "text"],
      ["candidate_ranking", "integer"],
      ["candidate_address", "text"],
      ["candidate_url", "text"],
      ["he_votes", "numeric"],
      ["candidate_total_votes", "numeric"],
      ["pct", "numeric"],
      ["created_at", "timestamp with time zone"],
    ],
    mstr_snapshots: [
      ["id", "integer"],
      ["timestamp_utc", "timestamp with time zone"],
      ["mstr_price", "numeric"],
      ["market_cap_million", "numeric"],
      ["enterprise_value_million", "numeric"],
      ["debt_million", "numeric"],
      ["pref_million", "numeric"],
      ["btc_price", "numeric"],
      ["btc_holdings", "numeric"],
      ["btc_nav_million", "numeric"],
      ["btc_nav_number_million", "numeric"],
      ["mnav", "numeric"],
    ],
    sharplink_snapshots: [
      ["id", "integer"],
      ["timestamp_utc", "timestamp with time zone"],
      ["sharplink_last_price", "numeric"],
      ["sharplink_latest_date", "text"],
      ["sharplink_latest_value", "numeric"],
      ["sharplink_change", "numeric"],
      ["sharplink_change_percent", "text"],
      ["sharplink_avg_volume_30day", "bigint"],
      ["eth_last_price", "numeric"],
      ["eth_latest_date", "date"],
      ["eth_latest_value", "numeric"],
      ["eth_change", "numeric"],
      ["eth_change_percent", "text"],
      ["impact3_date", "text"],
      ["impact3_market_cap", "bigint"],
      ["impact3_total_eth_holdings", "numeric"],
      ["impact3_eth_nav", "numeric"],
      ["impact3_basic_mnav", "numeric"],
      ["impact3_fully_diluted_mnav", "numeric"],
      ["impact3_enterprise_value", "bigint"],
    ],
    sr_snapshots: [
      ["id", "integer"],
      ["address", "text"],
      ["name", "text"],
      ["lastranking", "integer"],
      ["realtimeranking", "integer"],
      ["lastcyclevotes", "bigint"],
      ["realtimevotes", "bigint"],
      ["changevotes", "bigint"],
      ["brokerage", "integer"],
      ["voterbrokerage", "integer"],
      ["votespercentage", "double precision"],
      ["lastcyclevotespercentage", "double precision"],
      ["witnesstype", "integer"],
      ["annualizedrate", "double precision"],
      ["producedtotal", "bigint"],
      ["producedefficiency", "double precision"],
      ["blockreward", "bigint"],
      ["version", "integer"],
      ["reward", "bigint"],
      ["claimable_trx", "double precision"],
      ["timestamputc", "timestamp with time zone"],
      ["timestamphkt", "timestamp with time zone"],
      ["trx_balance", "numeric"],
      ["account_status", "text"],
      ["wallet_snapshot", "jsonb"],
    ],
    troninc_revenue_snapshots: [
      ["id", "bigint"],
      ["snapshot_time_utc", "timestamp with time zone"],
      ["snapshot_time_hkt", "timestamp without time zone"],
      ["address", "text"],
      ["trx_available", "numeric(38,6)"],
      ["trx_staked", "numeric(38,6)"],
      ["trx_staked_energy", "numeric(38,6)"],
      ["trx_staked_bandwidth", "numeric(38,6)"],
      ["trx_delegated_out", "numeric(38,6)"],
      ["trx_unstaking", "numeric(38,6)"],
      ["trx_withdrawable", "numeric(38,6)"],
      ["trx_total", "numeric(38,6)"],
      ["energy_limit", "bigint"],
      ["energy_used", "bigint"],
      ["energy_available", "bigint"],
      ["bandwidth_limit", "bigint"],
      ["bandwidth_used", "bigint"],
      ["bandwidth_available", "bigint"],
      ["vote_power", "bigint"],
      ["votes_used", "bigint"],
      ["votes", "jsonb"],
      ["claimable_reward_trx", "numeric(38,6)"],
      ["strx_balance", "numeric(38,18)"],
      ["trx_price_usd", "numeric(38,12)"],
      ["total_assets_usd", "numeric(38,6)"],
      ["assets", "jsonb"],
      ["created_at", "timestamp with time zone"],
    ],
    wallet_snapshots: [
      ["id", "bigint"],
      ["captured_at", "timestamp with time zone"],
      ["address", "text"],
      ["total_assets_usd", "numeric(40,24)"],
      ["total_assets_usd_raw", "text"],
      ["source", "text"],
      ["created_at", "timestamp with time zone"],
    ],
    wallet_tokens: [
      ["id", "bigint"],
      ["snapshot_id", "bigint"],
      ["token_id", "text"],
      ["token_name", "text"],
      ["token_abbr", "text"],
      ["token_type", "text"],
      ["token_decimal", "integer"],
      ["balance", "numeric(40,24)"],
      ["balance_raw", "text"],
      ["amount_usd", "numeric(40,24)"],
      ["amount_usd_raw", "text"],
      ["price_usd", "numeric(40,24)"],
      ["price_usd_raw", "text"],
      ["usd_ratio", "numeric(20,10)"],
      ["is_trx", "boolean"],
      ["is_strx", "boolean"],
      ["created_at", "timestamp with time zone"],
    ],
  };

  // The database migration and the browser render the same explicit column list.
  if (typeof module !== "undefined" && module.exports) {
    module.exports = publishedColumns;
    return;
  }

  function columnQuery(tables) {
    const names = tables.map(name => "'" + name.replace(/'/g, "''") + "'").join(", ");
    return `SELECT c.relname AS table_name, a.attname AS column_name,
                   pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname IN ('dashboard_read', 'public') AND pg_catalog.pg_table_is_visible(c.oid) AND c.relname IN (${names})
              AND a.attnum > 0 AND NOT a.attisdropped
              AND has_column_privilege(c.oid, a.attname, 'SELECT')
            ORDER BY c.relname, a.attnum`;
  }

  function tableCard(name, columns) {
    const escape = UI.escapeHtml;
    const heading = `<h3>${escape(name)}</h3>`;
    if (!columns.length) {
      return `<section class="schema-table">${heading}<p>No readable columns.</p></section>`;
    }
    const rows = columns.map(([column, type]) =>
      `<tr><th scope="row"><code>${escape(column)}</code></th>` +
      `<td>${escape(type)}</td></tr>`
    ).join("");
    return `<section class="schema-table">${heading}<table aria-label="${escape(name)} columns">` +
      '<thead><tr><th scope="col">Column</th><th scope="col">Type</th></tr></thead>' +
      `<tbody>${rows}</tbody></table></section>`;
  }

  function mount(editor) {
    const tables = editor.dataset.schemaTables.trim().split(/\s+/);
    const workspace = document.createElement("div");
    workspace.className = "sql-workspace";
    workspace.innerHTML =
      '<div class="sql-layout"><details class="sql-schema"><summary>Schema</summary>' +
      '<div class="schema-body" tabindex="0" role="region" aria-label="Table definitions">' +
      '<p class="schema-status" role="status"></p><div class="schema-tables"></div>' +
      '</div></details></div>';
    const layout = workspace.firstElementChild;
    const panel = layout.querySelector("details");
    const status = panel.querySelector(".schema-status");
    const content = panel.querySelector(".schema-tables");
    editor.before(workspace);
    layout.append(editor);

    const join = editor.dataset.schemaJoin;
    function render(columns) {
      const showJoin = join && join.split(" = ").every(ref => {
        const [table, key] = ref.split(".");
        return columns[table]?.some(([column]) => column === key);
      });
      const cards = tables.map(table => tableCard(table, columns[table] || []));
      return (showJoin ? `<p class="schema-join">Join on <code>${UI.escapeHtml(join)}</code></p>` : "") +
        cards.join("");
    }

    const published = render(publishedColumns);
    content.innerHTML = published;
    const referenceLabel = "Published schema · 28 Nov 2026";
    status.textContent = referenceLabel;
    let state = "idle";
    panel.addEventListener("toggle", async () => {
      if (!panel.open || state !== "idle") return;
      state = "loading";
      status.textContent = referenceLabel;
      try {
        const { rows } = await UI.runSql(columnQuery(tables), editor.dataset.queryOrigin, 12000);
        const columns = Object.fromEntries(tables.map(table => [table, []]));
        for (const row of rows) {
          columns[row.table_name].push([row.column_name, row.data_type]);
        }
        const live = render(columns);
        if (live !== published) content.innerHTML = live;
        status.textContent = "";
        state = "ready";
      } catch {
        status.textContent = referenceLabel + ". Reopen Schema to retry the live check.";
        state = "idle";
      }
    });
  }

  document.querySelectorAll("textarea[data-schema-tables]").forEach(mount);
})();
