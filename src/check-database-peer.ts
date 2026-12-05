// Transitional certificate inventory during the rollout. A certificate is eligible
// for pinning only after the server proves the DB credential bound to that TLS peer.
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
  console.info("DB TLS inventory", JSON.stringify({
    bound, issuer: cert.issuer?.CN, subject: cert.subject?.CN,
    san: cert.subjectaltname, expires: cert.valid_to,
    der: bound ? cert.raw.toString("base64") : undefined,
  }));
}
