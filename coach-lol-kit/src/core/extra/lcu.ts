import { readFileSync } from "node:fs";
import https from "node:https";

export function parseLockfile(text: string) {
  const [, , port, password] = text.trim().split(":");
  if (!port || !password) throw new Error("lockfile inválido");
  return { port: Number(port), password };
}

/** caPath: riotgames.pem baixado pelo setup.ps1 */
export function lcuRequest<T>(lockPath: string, caPath: string, path: string, method = "GET", body?: unknown): Promise<T> {
  const { port, password } = parseLockfile(readFileSync(lockPath, "utf8"));
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: "127.0.0.1", port, path, method,
        auth: `riot:${password}`,
        ca: readFileSync(caPath),
        checkServerIdentity: () => undefined, // certificado não lista o IP local
        headers: { "Content-Type": "application/json" },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          if ((res.statusCode ?? 500) >= 300) return reject(new Error(`LCU ${res.statusCode}`));
          resolve((data ? JSON.parse(data) : null) as T);
        });
      },
    );
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}
// Seleção: GET /lol-champ-select/v1/session
// Runas:   POST /lol-perks/v1/pages (somente após clique do usuário)
