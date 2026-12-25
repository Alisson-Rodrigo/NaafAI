import { readFileSync } from "node:fs";
import { riotTLS } from "../riot-tls";
import https from "node:https";

export function parseLockfile(text: string) {
  const parts = text.trim().split(":");
  const [, , port, password, protocol] = parts;
  if (parts.length !== 5 || protocol !== "https" || !/^\d{1,5}$/.test(port) ||
      Number(port) < 1 || Number(port) > 65535 || !password || /[\r\n]/.test(password)) {
    throw new Error("lockfile inválido");
  }
  return { port: Number(port), password };
}

/** caPath aponta para o certificado empacotado com o app. */
export function lcuRequest<T>(lockPath: string, caPath: string, path: string, method = "GET", body?: unknown): Promise<T> {
  if (!/^\/(?!\/)/.test(path) || /[\r\n]/.test(path)) throw new Error("Rota local inválida.");
  const { port, password } = parseLockfile(readFileSync(lockPath, "utf8"));
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: "127.0.0.1", port, path, method,
        auth: `riot:${password}`,
        ...riotTLS(caPath),
        headers: { "Content-Type": "application/json" },
      },
      (res) => {
        let data = "";
        res.setEncoding?.("utf8");
        res.on("error", () => reject(new Error("Resposta LCU interrompida.")));
        res.on("data", (c) => {
          data += c;
          if (data.length > 2_000_000) req.destroy(new Error("Resposta local muito grande."));
        });
        res.on("end", () => {
          if ((res.statusCode ?? 500) >= 300) return reject(new Error(`LCU ${res.statusCode}`));
          try { resolve((data ? JSON.parse(data) : null) as T); }
          catch { reject(new Error("Resposta LCU inválida.")); }
        });
      },
    );
    req.setTimeout(5000, () => req.destroy(new Error("LCU sem resposta.")));
    req.on("error", () => reject(new Error("Falha na conexão segura com o LCU.")));
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}
// Seleção: GET /lol-champ-select/v1/session
// Runas:   POST /lol-perks/v1/pages (somente após clique do usuário)
