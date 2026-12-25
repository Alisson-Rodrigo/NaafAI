import { readFileSync } from "node:fs";
import { join } from "node:path";
import { X509Certificate } from "node:crypto";
import { checkServerIdentity, type PeerCertificate } from "node:tls";

// Trust only the Riot root shipped with this build, never an arbitrary local CA bundle.
const RIOT_ROOT = "CA:8C:9D:32:5B:4C:DC:46:4C:6C:94:A5:85:C8:5E:91:EC:23:D4:0B:A5:BF:3A:E2:82:2B:95:1A:4A:50:4E:A3";

export function riotCertificatePath(packaged: boolean, appDir: string, resourcesDir: string) {
  return join(packaged ? resourcesDir : join(appDir, "resources"), "riotgames.pem");
}

export function verifyLocalRiot(host: string, cert: PeerCertificate) {
  if (host !== "127.0.0.1" && host !== "localhost") return new Error("Host local inválido.");
  // Both clients are restricted to loopback. Require a valid loopback SAN or localhost name.
  return checkServerIdentity("127.0.0.1", cert) && checkServerIdentity("localhost", cert);
}

export function riotTLS(file: string) {
  const root = new X509Certificate(readFileSync(file));
  // This exact X.509 v1 root predates Basic Constraints, so Node reports ca=false.
  if (root.fingerprint256 !== RIOT_ROOT) throw new Error("Certificado da Riot inválido.");
  return { ca: root.toString(), rejectUnauthorized: true, checkServerIdentity: verifyLocalRiot };
}
