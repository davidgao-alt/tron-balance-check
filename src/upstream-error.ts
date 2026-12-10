// Do not forward provider bodies, headers, URLs or free-form messages to logs.
const transportCodes = new Set([
  "PROVIDER_RESPONSE_TOO_LARGE",
  "ECONNREFUSED", "ECONNRESET", "ECONNABORTED", "ENOTFOUND", "EAI_AGAIN",
  "ETIMEDOUT", "ERR_NETWORK", "ERR_CANCELED", "ERR_BAD_REQUEST", "ERR_BAD_RESPONSE",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "ERR_TLS_CERT_ALTNAME_INVALID",
  "DB_TLS_PIN_MISMATCH",
]);

export function safeErrorDetails(error: unknown) {
  const e = error as { code?: string; response?: { status?: number } } | null;
  const status = e?.response?.status;
  const code = transportCodes.has(e?.code) || /^[0-9][0-9A-Z]{4}$/.test(e?.code ?? "") ? e.code : undefined;
  return {
    ...(Number.isInteger(status) && status >= 100 && status <= 599 ? { status } : {}),
    ...(code ? { code } : {}),
  };
}
