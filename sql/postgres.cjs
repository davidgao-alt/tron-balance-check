const { X509Certificate } = require("node:crypto");

// Warn about the leaf actually in use, not a retired cert in the overlap set.
const warned = new Set();
function warnExpiration(cert, now = Date.now()) {
  const until = Date.parse(cert.validTo);
  if (until - now > 30 * 86400000 || warned.has(cert.fingerprint256)) return;
  warned.add(cert.fingerprint256);
  console.warn("DB_TLS_ROTATION_DUE", {
    expires: new Date(until).toISOString(), fingerprint: cert.fingerprint256.slice(0, 11),
  });
}

function databaseOptions(databaseUrl, env = process.env) {
  const ssl = { minVersion: "TLSv1.2", rejectUnauthorized: true };
  const options = { ssl, enableChannelBinding: true, connectionTimeoutMillis: 10000 };
  if (!databaseUrl && env.RENDER !== "true") return options;

  let url;
  try { url = new URL(databaseUrl); } catch { throw Error("Invalid DATABASE_URL"); }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw Error("Expected a PostgreSQL URL");

  if (env.RENDER === "true") {
    if (!/^dpg-[a-z0-9]+-[a-z]$/.test(env.SNAPSHOT_DB_HOST || "") ||
        env.SNAPSHOT_DB_HOST !== url.hostname || (url.port && url.port !== "5432")) {
      throw Error("Database endpoint does not match the configured Render private host");
    }

    // Render's private endpoints present per-database self-signed certificates
    // without a DNS SAN. Trust only explicitly enrolled leaf certificates for
    // this host. Two certificates may overlap during a planned rotation.
    const encoded = (env.SNAPSHOT_DB_CERT || "").trim().split(/\s+/).filter(Boolean);
    if (!encoded.length) throw Error("Missing private database TLS certificate");
    const certs = encoded.map(der => new X509Certificate(Buffer.from(der, "base64")));
    ssl.ca = certs.map(cert => cert.toString());
    ssl.checkServerIdentity = (hostname, peer) => {
      const trusted = certs.find(cert => cert.raw.equals(peer.raw));
      if (hostname !== url.hostname || !trusted) {
        return Object.assign(Error("Unexpected private database TLS identity"), { code: "DB_TLS_PIN_MISMATCH" });
      }
      warnExpiration(trusted);
    };
  }

  // Pass connection fields individually. URL query parameters must never replace
  // the TLS settings or redirect libpq to another host.
  return {
    ...options,
    host: url.hostname,
    port: Number(url.port || 5432),
    database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

module.exports = { databaseOptions };
