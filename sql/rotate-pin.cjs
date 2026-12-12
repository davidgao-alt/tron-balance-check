// Run inside the target service with the prospective PUBLIC certificate on stdin:
// node sql/rotate-pin.cjs SNAPSHOT_DB_CERT dpg-...-a <independently-verified-sha256> < next.pem
// WALLET_DB_CERT and MSTR_DB_CERT select the corresponding Web targets.
// Stage the output in the selected variable and deploy. Once all readers and
// writers have verified the new leaf, retire the old one with --only-new.
// Never derive the approved fingerprint from the failing connection itself.
const { X509Certificate } = require("node:crypto");

function rotate(env, variable, host, expected, input, onlyNew = false) {
  if (!["SNAPSHOT_DB_CERT", "WALLET_DB_CERT", "MSTR_DB_CERT"].includes(variable) ||
      !/^dpg-[a-z0-9]+-[a-z]$/.test(host) || env[variable.replace(/CERT$/, "HOST")] !== host) {
    throw Error("Check the target and enrolled private host.");
  }
  const next = new X509Certificate(input);
  const approved = expected.replaceAll(":", "").toUpperCase();
  if (next.fingerprint256.replaceAll(":", "") !== approved ||
      Date.parse(next.validTo) <= Date.now() || Date.parse(next.validFrom) > Date.now() ||
      !next.verify(next.publicKey)) throw Error("Unverified or invalid certificate.");
  const der = next.raw.toString("base64");
  const pins = (env[variable] || "").trim().split(/\s+/).filter(Boolean);
  if (!pins.length) throw Error("No existing enrollment.");
  if (onlyNew && !pins.includes(der)) throw Error("Stage the new pin before retirement.");
  const result = onlyNew ? [der] : [...new Set([...pins, der])];
  if (result.length > 2) throw Error("Retire the previous pin first.");
  return result.join(" ");
}

if (require.main === module) {
  const [, , variable, host, fingerprint, flag] = process.argv;
  if (flag && flag !== "--only-new") throw Error("Unexpected option.");
  console.log(rotate(process.env, variable, host, fingerprint, require("node:fs").readFileSync(0), flag === "--only-new"));
}
module.exports = { rotate };
