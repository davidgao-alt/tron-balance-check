// Shared by the HTTP CSV endpoint and downloads of already-rendered results.
function csvCell(value) {
  if (value == null) return "";
  let text = typeof value === "object" ? (value instanceof Date ? value.toISOString() : JSON.stringify(value)) : String(value);
  // PostgreSQL sends numeric and bigint values as strings. Keep ordinary signed
  // numbers numeric, while treating other formula-like cells (including headers) as text.
  if (typeof value === "string" &&
      (/^[\s\x00-\x1f]*[=+@\-＝＋＠－]/u.test(text) || /^[\t\r\n]/.test(text)) &&
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
    text = "'" + text;
  }
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

if (typeof module !== "undefined") module.exports = csvCell;
