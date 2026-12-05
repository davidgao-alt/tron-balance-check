// Transitional certificate inventory during the rollout. A certificate is eligible
// for pinning only after the server proves the DB credential bound to that TLS peer.
import { X509Certificate } from "node:crypto";
import { Client } from "pg";
import type { EventEmitter } from "node:events";
import type { TLSSocket } from "node:tls";

export async function connectAndCheckPeer(client: Client) {
  if (process.env.RENDER !== "true") return client.connect();
  const pg = client as Client & {
    enableChannelBinding: boolean;
    connection: EventEmitter & { stream: TLSSocket };
    saslSession?: { mechanism: string };
  };
  pg.enableChannelBinding = true;
  let bound = false;
  pg.connection.once("authenticationSASLFinal", () => {
    bound = pg.saslSession?.mechanism === "SCRAM-SHA-256-PLUS";
  });
  await client.connect();
  const cert = pg.connection.stream.getPeerCertificate();
  // If the managed role can read the configured server certificate, compare it
  // directly. The query selects only the public PEM block and never a key.
  let fileMatch = false;
  try {
    const result = await client.query(`SELECT substring(pg_read_file(current_setting('ssl_cert_file'))
      from '-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----') AS pem`);
    fileMatch = new X509Certificate(result.rows[0].pem).raw.equals(cert.raw);
    if (!fileMatch) throw Error("Server TLS certificate differs from its configured file");
  } catch (err) {
    if (err.code !== "42501") throw err;
  }
  console.info("DB TLS inventory", JSON.stringify({
    bound, fileMatch, issuer: cert.issuer?.CN, subject: cert.subject?.CN,
    san: cert.subjectaltname, expires: cert.valid_to,
    der: cert.raw.toString("base64"),
  }));
}
