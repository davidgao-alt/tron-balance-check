import { safeErrorDetails } from "./upstream-error";
import { fetchProviderJson } from "./provider-http";
function toNumber(x: any): number {
  if (x == null || !String(x).trim()) return NaN;
  return Number(String(x).replace(/,/g, ""));
}

export async function fetchMstrSnapshot() {
  const mstrUrl = "https://api.strategy.com/btc/mstrKpiData";
  const btcUrl = "https://api.strategy.com/btc/bitcoinKpis";

  const [mstrData, btcData] = await Promise.all([
    fetchProviderJson(mstrUrl),
    fetchProviderJson(btcUrl),
  ]);

  const m = mstrData[0];
  const b = btcData.results;

  const mstrPrice = toNumber(m.price);               // USD
  const marketCap_Million = toNumber(m.marketCap);   // million USD
  const enterpriseValue_Million = toNumber(m.entVal);
  const debt_Million = toNumber(m.debt);
  const pref_Million = toNumber(m.pref);

  // BTC metrics
  const btcPrice = toNumber(b.latestPrice);          // USD
  const btcHoldings = toNumber(b.btcHoldings);      // BTC
  const btcNav_Million = toNumber(b.btcNav);        // million USD
  const btcNavNumber_Million = toNumber(b.btcNavNumber); // million USD

  // mNAV = Enterprise Value / BTC NAV
  const mnav = enterpriseValue_Million / btcNavNumber_Million;

  const output = {
    mstrPrice,
    marketCap_Million,
    enterpriseValue_Million,
    debt_Million,
    pref_Million,
    btcPrice,
    btcHoldings,
    btcNav_Million,
    btcNavNumber_Million,
    mnav,
  };

  if (!Object.values(output).every(Number.isFinite)) throw Error("Invalid Strategy snapshot");
  return output;
}

// 保留原来的用法：ts-node mstr-fetch.ts 仍然直接打印 JSON
if (require.main === module) {
  fetchMstrSnapshot()
    .then((out) => console.log(JSON.stringify(out, null, 2)))
    .catch(err => console.error("Strategy fetch failed", safeErrorDetails(err)));
}
