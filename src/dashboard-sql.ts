import { parse } from "libpg-query";
import { parse as parse17 } from "libpg-query-17";
import { datasets } from "./public-tables";

export class PublicQueryLimit extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function webTables(host = process.env.RENDER_EXTERNAL_HOSTNAME): string[] {
  switch (host) {
    case "tronscan-sr-metrics.onrender.com": return datasets.sr;
    case "troninc-wallet-event-query.onrender.com": return datasets.wallet;
    case "mstr-sharplink-snapshot.onrender.com": return datasets.mstr;
    default: return process.env.RENDER === "true" ? [] : Object.values(datasets).flat();
  }
}

const names = (s: string) => new Set(s.split(/\s+/));
const functions = names(`count sum avg min max round trunc abs floor ceil ceiling mod power sqrt
  lag lead row_number rank dense_rank first_value last_value date_trunc date_part extract
  timezone now to_char lower upper length trim btrim substring concat concat_ws
  jsonb_array_elements jsonb_array_elements_text jsonb_array_length jsonb_typeof
  jsonb_extract_path_text jsonb_agg jsonb_build_object string_agg array_agg`);
const types = names(`int2 int4 int8 integer bigint smallint numeric decimal float4 float8 real
  text varchar bpchar bool boolean date timestamp timestamptz time timetz interval json jsonb`);
const operators = names("= <> != < <= > >= + - * / % ^ || -> ->> #> #>> @> <@ ? ?| ?& ~~ !~~ ~~* !~~*");

const betweenKinds = names("AEXPR_BETWEEN AEXPR_NOT_BETWEEN AEXPR_BETWEEN_SYM AEXPR_NOT_BETWEEN_SYM");

function deny(): never {
  throw new PublicQueryLimit(403, "Use a read-only SELECT on published tables with supported SQL expressions.");
}

function allowedName(parts: any[], allowed: Set<string>) {
  if (!Array.isArray(parts)) deny();
  const ids = parts.map(p => p.String?.sval);
  if (ids.length === 2 && ids[0] === "pg_catalog") ids.shift();
  if (ids.length !== 1 || !allowed.has(ids[0])) deny();
}

// Fields containing plain protobuf structs (rather than tagged Nodes) are
// explicitly dispatched below. Unrecognized grammar or fields fail closed.
const fields: Record<string, string> = {
  SelectStmt: "distinctClause targetList fromClause whereClause groupClause groupDistinct havingClause windowClause valuesLists sortClause limitOffset limitCount limitOption op all larg rarg",
  RangeVar: "schemaname relname inh relpersistence alias",
  RangeSubselect: "lateral subquery alias",
  RangeFunction: "lateral ordinality is_rowsfrom functions alias",
  JoinExpr: "jointype isNatural larg rarg usingClause join_using_alias quals alias",
  Alias: "aliasname colnames",
  ResTarget: "name val",
  ColumnRef: "fields",
  FuncCall: "funcname args agg_order agg_filter over agg_within_group agg_star agg_distinct funcformat",
  WindowDef: "name refname partitionClause orderClause frameOptions startOffset endOffset",
  TypeCast: "arg typeName",
  TypeName: "names typmods typemod arrayBounds",
  A_Expr: "kind name lexpr rexpr rexpr_list_start rexpr_list_end",
  BoolExpr: "boolop args",
  BooleanTest: "arg booltesttype",
  NullTest: "arg nulltesttype argisrow",
  SortBy: "node sortby_dir sortby_nulls useOp",
  SubLink: "subLinkType testexpr operName subselect",
  List: "items",
  A_ArrayExpr: "elements list_start list_end",
  CoalesceExpr: "args",
  MinMaxExpr: "op args",
  CaseExpr: "arg args defresult",
  CaseWhen: "expr result",
  SQLValueFunction: "op typmod",
  GroupingSet: "kind content",
  GroupingFunc: "args",
  A_Star: "",
  String: "sval",
  Integer: "ival",
};
const shape = new Map(Object.entries(fields).map(([k,v]) => [k, names(v)]));
const clockValues = names("SVFOP_CURRENT_DATE SVFOP_CURRENT_TIME SVFOP_CURRENT_TIMESTAMP SVFOP_LOCALTIME SVFOP_LOCALTIMESTAMP SVFOP_CURRENT_TIME_N SVFOP_CURRENT_TIMESTAMP_N SVFOP_LOCALTIME_N SVFOP_LOCALTIMESTAMP_N");

export async function validateDashboardSql(sql: string, tables: readonly string[]) {
  if (Buffer.byteLength(sql, "utf8") > 16 * 1024) throw new PublicQueryLimit(413, "SQL exceeds 16 KiB.");
  if (!sql.trim() || sql.includes("\0")) throw new PublicQueryLimit(400, "Enter a SELECT query.");
  let statements;
  const parseSql = tables === datasets.wallet ? parse17 : parse;
  try { statements = (await parseSql(sql)).stmts; } catch { throw new PublicQueryLimit(400, "Invalid PostgreSQL syntax."); }
  if (statements.length !== 1 || !statements[0].stmt.SelectStmt) deny();

  function node(value: any, scope: Set<string>, depth: number) {
    if (depth > 80) deny();
    if (value == null || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const child of value) node(child, scope, depth + 1);
      return;
    }
    const keys = Object.keys(value);
    if (!keys.length) return; // e.g. plain DISTINCT or an absent function column list
    if (keys.length !== 1) deny();
    struct(keys[0], value[keys[0]], scope, depth + 1);
  }

  function struct(kind: string, data: any, scope: Set<string>, depth: number) {
    if (depth > 80) deny();
    if (kind === "A_Const") return; // Only PostgreSQL-parsed literal values.
    const keys = shape.get(kind);
    if (!keys) deny();
    if (kind === "SelectStmt" && data.withClause) {
      const clause = data.withClause;
      if (clause.recursive) deny();
      scope = new Set(scope);
      for (const entry of clause.ctes) {
        const cte = entry.CommonTableExpr;
        if (!cte?.ctequery?.SelectStmt || cte.search_clause || cte.cycle_clause) deny();
        node(cte.ctequery, scope, depth + 1);
        scope.add(cte.ctename);
      }
    }
    if (kind === "RangeVar") {
      const published = tables.includes(data.relname) &&
        (!data.schemaname || ["public", "dashboard_read"].includes(data.schemaname));
      if (!published && (data.schemaname || !scope.has(data.relname))) deny();
    }
    if (kind === "FuncCall") allowedName(data.funcname, functions);
    if (kind === "TypeName") allowedName(data.names, types);
    if (kind === "A_Expr" && !betweenKinds.has(data.kind)) allowedName(data.name, operators);
    if (kind === "SortBy" && data.useOp) allowedName(data.useOp, operators);
    if (kind === "SubLink" && data.operName) allowedName(data.operName, operators);
    if (kind === "SQLValueFunction" && !clockValues.has(data.op)) deny();
    for (const [k, child] of Object.entries(data)) {
      if (k === "location" || (kind === "SelectStmt" && k === "withClause")) continue;
      if (!keys.has(k)) deny();
      if (k === "alias" || k === "join_using_alias") struct("Alias", child, scope, depth + 1);
      else if (kind === "SelectStmt" && (k === "larg" || k === "rarg")) struct("SelectStmt", child, scope, depth + 1);
      else if (k === "typeName") struct("TypeName", child, scope, depth + 1);
      else if (k === "over") struct("WindowDef", child, scope, depth + 1);
      else node(child, scope, depth + 1);
    }
  }
  node(statements[0].stmt, new Set(), 0);
}
