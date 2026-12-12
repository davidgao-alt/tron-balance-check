import { setTimeout as sleep } from "node:timers/promises";
import { safeErrorDetails } from "./upstream-error";

const temporary = new Set([
  "ECONNRESET", "ECONNREFUSED", "ECONNABORTED", "EAI_AGAIN", "ETIMEDOUT", "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT",
]);

// Only wrap a single provider read. No DB calls, transactions or job replays here.
export async function retryRead<T>(read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await read();
    } catch (error) {
      const status = error?.response?.status;
      const transient = status != null
        ? status === 408 || status === 429 || (status >= 500 && status < 600)
        : error?.name === "TimeoutError" || temporary.has(error?.cause?.code ?? error?.code);
      signal?.throwIfAborted();
      // Give cron collectors their longer rate-limit recovery window.
      const rateLimited = status === 429 && !signal;
      if (!transient || attempt >= (rateLimited ? 5 : 3)) throw error;
      const header = error.response?.headers?.["retry-after"];
      const delay = !header ? 0 : /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
      if (delay > 30000) throw error; // don't retry sooner than the provider allows
      const wait = rateLimited ? 5000 * (attempt + 1) : (status === 429 ? 2500 : 500) * attempt;
      const ms = Math.max(delay || 0, wait + Math.floor(Math.random() * 200));
      console.warn("Retrying provider read", { attempt, ms, ...safeErrorDetails(error) });
      await sleep(ms, undefined, { signal });
    }
  }
}
