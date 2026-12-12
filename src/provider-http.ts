import { retryRead } from "./retry-read";
import axios from "axios";

const MiB = 1024 * 1024;
const providerNames: Record<string, string> = {
  "api.trongrid.io": "TronGrid",
  "apilist.tronscan.org": "Tronscan",
  "pro-api.coinmarketcap.com": "CoinMarketCap",
  "query1.finance.yahoo.com": "Yahoo",
  "www.sharplink.com": "SharpLink",
  "api.strategy.com": "Strategy",
};

export class ProviderResponseTooLarge extends Error {
  readonly code = "PROVIDER_RESPONSE_TOO_LARGE";
  constructor(url: string) {
    super("Provider response exceeded its byte limit");
    const provider = providerNames[new URL(url).hostname] || "upstream";
    console.warn("Provider response rejected", { provider, code: this.code });
  }
}

// Fetch delivers decompressed chunks. Count those bytes even on chunked responses.
export async function readProviderJson(response: Response, url: string, maxBytes = MiB) {
  if (!response.body) throw new Error("Missing provider response body");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new ProviderResponseTooLarge(url);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks, bytes)));
}

export const providerListLimit = 8 * MiB;

// Provider credentials are valid for the original HTTPS endpoint only.
export function createProviderHttp(baseURL?: string, headers?: Record<string, string>) {
  const client = axios.create({ adapter: "http", maxRedirects: 0, timeout: 30_000,
    maxContentLength: providerListLimit, baseURL, headers });
  client.interceptors.response.use(undefined, error => {
    if (axios.isAxiosError(error) && error.code === "ERR_BAD_RESPONSE" &&
        /^maxContentLength size of \d+ exceeded$/.test(error.message)) {
      throw new ProviderResponseTooLarge(client.getUri(error.config));
    }
    throw error;
  });
  return client;
}

export const providerHttp = createProviderHttp();

// Scope retries to callers that only read, including the wallet's constant contract call.
export const providerReads = {
  get<T = any>(...args: Parameters<typeof providerHttp.get>) {
    return retryRead(() => providerHttp.get<T>(...args));
  },
  post<T = any>(...args: Parameters<typeof providerHttp.post>) {
    return retryRead(() => providerHttp.post<T>(...args));
  },
};

export function fetchProviderJson(url: string | URL, headers: Record<string, string> = {}, signal?: AbortSignal) {
  return retryRead(async () => {
    const timeout = AbortSignal.timeout(15000);
    const res = await fetch(url, { headers, signal: signal ? AbortSignal.any([timeout, signal]) : timeout, redirect: "error" });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw Object.assign(Error("Provider read failed"), {
        response: { status: res.status, headers: { "retry-after": res.headers.get("retry-after") } },
      });
    }
    return readProviderJson(res, String(url));
  }, signal);
}
