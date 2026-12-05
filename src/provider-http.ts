import axios from "axios";

// Provider credentials are valid for the original HTTPS endpoint only.
export function createProviderHttp(baseURL?: string, headers?: Record<string, string>) {
  return axios.create({ adapter: "http", maxRedirects: 0, timeout: 30_000, baseURL, headers });
}

export const providerHttp = createProviderHttp();
