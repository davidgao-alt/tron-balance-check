export const datasets = {
  sr: ["sr_snapshots", "he_vote_snapshots", "troninc_revenue_snapshots"],
  wallet: ["wallet_snapshots", "wallet_tokens", "cmc_usdt_supply_snapshots"],
  mstr: ["mstr_snapshots", "sharplink_snapshots"],
};

const schema: Record<string, [string, string][]> = require("./public/assets/sql-schema.js");

export function publicColumns(table: string): string[] {
  return schema[table].map(([name]) => name);
}

export const mstrColumns = publicColumns("mstr_snapshots").join(", ");
export const sharplinkColumns = publicColumns("sharplink_snapshots").join(", ");
