import { retryRead } from "./retry-read";
import { safeErrorDetails } from "./upstream-error";
// src/tronscan-sr-fetch.ts

import { createProviderHttp, providerReads } from "./provider-http";
import TronWeb from "tronweb";

// ======================================================
// tracked address
// ======================================================

const ADDRESS =
  "TGydWLsWzUnYG6fPvrVeMSs1UJBTTFgXY3";

type WitnessData = {
  lastRanking?: number;
  realTimeRanking?: number;
  ranking?: number;

  address: string;
  name: string;

  lastCycleVotes: number;
  realTimeVotes: number;
  changeVotes: number;

  brokerage: number;
  voterBrokerage: number;

  votesPercentage: number;
  lastCycleVotesPercentage?: number;

  witnessType: number;
  annualizedRate: string;

  producedTotal: number;
  producedEfficiency?: number;

  blockReward?: number;

  version: number;
};

// ======================================================
// TronGrid
// ======================================================

const scanHeaders = process.env.TRONSCAN_API_KEY ? { "TRON-PRO-API-KEY": process.env.TRONSCAN_API_KEY } : {};

const TRONGRID_API_KEY =
  process.env.TRONGRID_API_KEY || "";

const gridHost = "https://api.trongrid.io";
const grid = new TronWeb.providers.HttpProvider(gridHost);
grid.instance = createProviderHttp(gridHost, TRONGRID_API_KEY ? { "TRON-PRO-API-KEY": TRONGRID_API_KEY } : {});
const tronWeb = new TronWeb.TronWeb({ fullNode: grid, solidityNode: grid, eventServer: grid });

// ======================================================
// sleep
// ======================================================

function sleep(ms: number) {
  return new Promise((resolve) =>
    setTimeout(resolve, ms)
  );
}

// ======================================================
// get full Tronscan witness detail safely
// ======================================================

async function getWitnessDetailSafe(address: string): Promise<any> {
  await sleep(1000);
  const res = await providerReads.get("https://apilist.tronscan.org/api/vote/witness", {
    headers: scanHeaders, params: { address }, timeout: 30000,
  });
  if (!res.data?.data) throw Error("Missing witness detail");
  return res.data.data;
}

async function getRewardSafe(address: string) {
  await sleep(3000);
  return Number(await retryRead(() => tronWeb.trx.getReward(address)));
}

async function getTrxBalanceSafe(address: string) {
  await sleep(1000);
  return Number(await retryRead(() => tronWeb.trx.getBalance(address))) / 1e6;
}

// build row
// ======================================================

async function buildRow(
  d: WitnessData
) {
  console.log(
    `Fetching: ${
      d.ranking ??
      d.realTimeRanking ??
      d.lastRanking ??
      "-"
    } - ${d.name}`
  );

  const reward =
    await getRewardSafe(d.address);

  const claimableTRX =
    reward / 1e6;

  const trxBalance =
    await getTrxBalanceSafe(d.address);

  const timestampUTC =
    new Date().toISOString();

  const timestampHKT =
    new Date()
      .toLocaleString(
        "sv-SE",
        {
          timeZone:
            "Asia/Hong_Kong",
        }
      )
      .replace(" ", "T");

  return {
    timestampUTC,
    timestampHKT,

    lastRanking:
      d.lastRanking ??
      d.ranking ??
      null,

    realTimeRanking:
      d.realTimeRanking ??
      d.ranking ??
      null,

    address:
      d.address,

    name:
      d.name,

    lastCycleVotes:
      d.lastCycleVotes,

    realTimeVotes:
      d.realTimeVotes,

    changeVotes:
      d.changeVotes,

    brokerage:
      d.brokerage,

    voterBrokerage:
      d.voterBrokerage,

    votesPercentage:
      d.votesPercentage,

    lastCycleVotesPercentage:
      d.lastCycleVotesPercentage ??
      null,

    witnessType:
      d.witnessType,

    annualizedRate:
      d.annualizedRate ??
      "0",

    producedTotal:
      d.producedTotal,

    producedEfficiency:
      d.producedEfficiency ??
      null,

    blockReward:
      d.blockReward ??
      null,

    version:
      d.version,

    reward,

    "Claimable Voter/SR Rewards":
      claimableTRX,

    trxBalance,
  };
}

// ======================================================
// main fetch
// ======================================================

export async function fetchSrSnapshot(excludeAddress?: string) {
  try {
    const output = [];

    // ==================================================
    // 1. fetch tracked address full detail
    // ==================================================

    const mainWitness =
      await getWitnessDetailSafe(ADDRESS);

    console.log(
      `Fetched tracked address: ${mainWitness.name}`
    );

    const mainRow =
      await buildRow(mainWitness);

    output.push(mainRow);

    // ==================================================
    // 2. fetch top 27 SR list
    // ==================================================

    const srRes: any =
      await providerReads.get(
        "https://apilist.tronscan.org/api/pagewitness",
        {
          params: {
            limit: 50,
            start: 0,
          },
          headers: scanHeaders,
          timeout: 30000,
        }
      );

    const srList =
      (srRes.data.data || [])
        .sort(
          (a: any, b: any) =>
            a.ranking - b.ranking
        )
        .slice(0, 27);

    console.log(
      `Fetched top SR count = ${srList.length}`
    );

    // ==================================================
    // 3. fetch full detail for every Top 27 SR
    //    and skip tracked address if it enters Top 27
    // ==================================================

    for (const sr of srList) {
      if (sr.address === ADDRESS || sr.address === excludeAddress) {
        console.log(
          `Skipping separately collected address in Top 27: ${sr.name} (${sr.address})`
        );

        continue;
      }

      console.log(
        `Fetching full witness detail: ${sr.ranking} - ${sr.name}`
      );

      const detail =
        await getWitnessDetailSafe(
          sr.address
        );

      // 防止 detail endpoint 偶尔不带 ranking，
      // 用 pagewitness 的 ranking 作为 fallback
      if (
        detail.ranking == null &&
        detail.realTimeRanking == null
      ) {
        detail.ranking =
          sr.ranking;
      }

      if (!detail.name) {
        detail.name =
          sr.name;
      }

      const row =
        await buildRow(detail);

      output.push(row);
    }

    console.log(
      `Total unique rows = ${output.length}`
    );

    return output;
  } catch (err) {
    console.error("SR fetch failed:", safeErrorDetails(err));

    throw err;
  }
}

// ======================================================
// local test
// ======================================================

if (require.main === module) {
  fetchSrSnapshot()
    .then((out) => {
      console.log(
        JSON.stringify(
          out,
          null,
          2
        )
      );

      console.log(
        `rows = ${out.length}`
      );
    })
    .catch(err => { console.error("SR fetch failed", safeErrorDetails(err)); process.exitCode = 1; });
}