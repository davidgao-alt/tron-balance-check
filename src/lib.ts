import { readProviderJson } from "./provider-http";
export const BASE = "https://api.trongrid.io";
export const CONTRACT = "TU3kjFuhtEo42tsCBtfYUAZxoqQ4yuSLQ5";
export const PAGE_LIMIT = 200;
export const SRTX_INTEGER_OUTPUT = false;

export function toDecimalString(raw: string | number | bigint, decimals: number): string {
  let s = typeof raw === "bigint" ? raw.toString() : String(raw);
  let neg = false;
  if (s.startsWith("-")) { neg = true; s = s.slice(1); }
  while (s.length <= decimals) s = "0" + s;
  const intPart = s.slice(0, s.length - decimals);
  const fracPart = s.slice(s.length - decimals);
  return (neg ? "-" : "") + intPart + "." + fracPart;
}

export function trimZeros(s: string): string {
  if (!s.includes(".")) return s;
  s = s.replace(/\.?0+$/, "");
  return s === "" || s === "-" ? "0" : s;
}

export function divScaled(aRaw: string, aDec: number, bRaw: string, bDec: number, outDec: number): string {
  const A = BigInt(aRaw);
  const B = BigInt(bRaw);
  if (B === 0n) return "";
  const scale = BigInt(10) ** BigInt(bDec - aDec + outDec);
  const q = (A * scale) / B;
  const s = toDecimalString(q, outDec);
  return trimZeros(s);
}

const pad = (n: number) => (n < 10 ? "0" + n : "" + n);
export function toUTC(ms: number) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours()
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

// ---- axios 调 Trongrid v1 ----
type EventPage = { data: Record<string, any>[]; meta?: { fingerprint?: string } };

async function httpGet(path: string, params: Record<string, string | number | boolean>, signal: AbortSignal): Promise<EventPage> {
  const url = new URL(path, BASE);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const headers: Record<string, string> = {};
  if (process.env.TRON_PRO_API_KEY) headers["TRON-PRO-API-KEY"] = process.env.TRON_PRO_API_KEY;
  const response = await fetch(url, { headers, signal, redirect: "error" });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw Object.assign(Error("Event request failed"), { response: { status: response.status } });
  }
  return await readProviderJson(response, url.href) as EventPage;
}

export function parseAmountsExact(ev: any) {
  const r = ev?.result || {};
  const sKeys = ["strxAmount","tokenAmount","shares","mintAmount","stAmount","sAmount","receive_shares"];
  const tKeys = ["trxAmount","amount","value","depositAmount","withdrawAmount","receive_amount","balance"];
  const pick = (ks: string[]) => { for (const k of ks) if (r[k] != null) return String(r[k]); return null; };

  const strxRaw = pick(sKeys);
  const trxRaw  = pick(tKeys);
  const strxExact = strxRaw ? toDecimalString(strxRaw, 18) : "";
  const trxExact  = trxRaw  ? toDecimalString(trxRaw, 6)  : "";
  const strxFloor = strxRaw ? (BigInt(strxRaw) / (10n ** 18n)).toString() : "";
  const trxFloor  = trxRaw  ? (BigInt(trxRaw)  / (10n ** 6n)).toString()  : "";
  const ratioStr = (trxRaw && strxRaw) ? divScaled(trxRaw, 6, strxRaw, 18, 15) : "";
  return { strxRaw, trxRaw, strxExact, trxExact, strxFloor, trxFloor, ratioStr };
}

export class Top5Incomplete extends Error {}
export class Top5Busy extends Error {}
const pending = new Map<string, Promise<any[]>>();

export function fetchDWBefore(targetMs: number, lookbackHours: number) {
  const key = targetMs + ":" + lookbackHours;
  const existing = pending.get(key);
  if (existing) return existing;
  if (pending.size >= 6) throw new Top5Busy("Top 5 is busy. Try again shortly.");
  const job = collectEvents(targetMs, lookbackHours, AbortSignal.timeout(30000)).finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

export async function collectEvents(targetMs: number, lookbackHours: number, signal: AbortSignal, get = httpGet) {
  const minTs = targetMs - lookbackHours * 3600 * 1000;
  const seen = new Set<string>();
  const events: any[] = [];
  let fingerprint: string | undefined;
  try {
    for (let page = 0; page < 12; page++) {
      const params = { only_confirmed: true, limit: PAGE_LIMIT, min_timestamp: minTs,
        max_timestamp: targetMs, order_by: "block_timestamp,desc", ...(fingerprint ? { fingerprint } : {}) };
      const response = await get(`/v1/contracts/${CONTRACT}/events`, params, signal);
      if (!Array.isArray(response?.data)) throw Error("Invalid event response");
      for (const event of response.data) {
        const ts = Number(event.block_timestamp ?? event.timestamp);
        if ((event.event_name === "Deposit" || event.event_name === "Withdraw") && ts >= minTs && ts <= targetMs) events.push(event);
      }
      fingerprint = response.meta?.fingerprint;
      if (events.length >= 5 || !fingerprint) {
        return events.sort((a, b) => Number(b.block_timestamp ?? b.timestamp) - Number(a.block_timestamp ?? a.timestamp)).slice(0, 5);
      }
      if (seen.has(fingerprint)) break;
      seen.add(fingerprint);
    }
  } catch (err) {
    if (!signal.aborted && err?.code !== "ECONNABORTED") throw err;
  }
  throw new Top5Incomplete("Top 5 search incomplete. Try a shorter lookback or retry later.");
}
