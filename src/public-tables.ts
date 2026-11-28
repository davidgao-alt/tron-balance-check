const schema: Record<string, [string, string][]> = require("./public/assets/sql-schema.js");

export function publicColumns(table: string): string[] {
  return schema[table].map(([name]) => name);
}

export const mstrColumns = publicColumns("mstr_snapshots").join(", ");
export const sharplinkColumns = publicColumns("sharplink_snapshots").join(", ");
