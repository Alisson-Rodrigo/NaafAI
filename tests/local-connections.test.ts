import { expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import https from "node:https";
import { rootCertificates, type PeerCertificate } from "node:tls";
import { EventEmitter } from "node:events";
import axios from "axios";
import { getSnapshot } from "../src/core/game";
import { lcuRequest, parseLockfile } from "../src/core/extra/lcu";
import { riotCertificatePath, riotTLS, verifyLocalRiot } from "../src/core/riot-tls";
import { liveDecision } from "../src/core/live-alerts";
import type { GameSnapshot } from "../src/core/types";

vi.mock("electron", () => ({ app: { isPackaged: false, getAppPath: () => process.cwd() } }));
vi.mock("axios", () => ({ default: { create: vi.fn(() => ({
  get: vi.fn().mockRejectedValue({ code: "ECONNREFUSED" })
})) } }));

const ca = join(process.cwd(), "resources", "riotgames.pem");
it("loads the shipped root in development and resolves the packaged resource", () => {
  expect(riotCertificatePath(false, process.cwd(), "other")).toBe(ca);
  expect(riotCertificatePath(true, "", "bundle")).toBe(join("bundle", "riotgames.pem"));
  expect(riotTLS(ca)).toMatchObject({ rejectUnauthorized: true, checkServerIdentity: verifyLocalRiot });
});

it("rejects a missing certificate and a different trusted root", () => {
  const dir = mkdtempSync(join(tmpdir(), "naafai-ca-"));
  try {
    const file = join(dir, "riotgames.pem");
    expect(() => riotTLS(file)).toThrow();
    writeFileSync(file, rootCertificates[0]);
    expect(() => riotTLS(file)).toThrow("inválido");
  } finally { rmSync(dir, { force: true, recursive: true }); }
});

it("requires the local client identity", () => {
  const peer = (subjectaltname: string) => ({ subjectaltname }) as PeerCertificate;
  expect(verifyLocalRiot("127.0.0.1", peer("DNS:localhost"))).toBeUndefined();
  expect(verifyLocalRiot("127.0.0.1", peer("IP Address:127.0.0.1"))).toBeUndefined();
  expect(verifyLocalRiot("127.0.0.1", peer("DNS:other.invalid"))).toBeInstanceOf(Error);
  expect(verifyLocalRiot("other.invalid", peer("DNS:localhost"))).toBeInstanceOf(Error);
});

it("handles a closed game without a proxy, redirects or insecure TLS", async () => {
  await expect(getSnapshot()).resolves.toBeNull();
  expect(axios.create).toHaveBeenCalledWith(expect.objectContaining({
    baseURL: "https://127.0.0.1:2999", proxy: false, maxRedirects: 0,
    httpsAgent: expect.objectContaining({ options: expect.objectContaining(riotTLS(ca)) }),
  }));
});

it("validates LCU parameters and rejects redirects", async () => {
  expect(() => parseLockfile("Riot:12:70000:fake:https")).toThrow();
  expect(() => parseLockfile("Riot:12:8111:fake:http")).toThrow();
  const dir = mkdtempSync(join(tmpdir(), "naafai-lcu-"));
  const request = vi.spyOn(https, "request").mockImplementation(((options: unknown, done: any) => {
    const req = Object.assign(new EventEmitter(), { setTimeout() {}, end() {
      const result = Object.assign(new EventEmitter(), { statusCode: 302 });
      done(result);
      result.emit("end");
    } });
    return req;
  }) as any);
  try {
    const lock = join(dir, "lockfile");
    writeFileSync(lock, "Riot:12:8111:fake:https");
    expect(() => lcuRequest(lock, ca, "//other.invalid")).toThrow();
    await expect(lcuRequest(lock, ca, "/session")).rejects.toThrow("LCU 302");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      host: "127.0.0.1", port: 8111, ...riotTLS(ca),
    }), expect.any(Function));
  } finally { request.mockRestore(); rmSync(dir, { force: true, recursive: true }); }
});

it("ignores arbitrary directions and announces only the player's observable facts", () => {
  const player = { activePlayerLevel: 6, activePlayerGold: 1721.5 } as GameSnapshot;
  expect(liveDecision(player, ["invada agora", "rota do adversário"]).shouldSpeak).toBe(false);
  const decision = liveDecision(player, ["invada agora", "level up chave: dado ignorado"]);
  expect(decision).toMatchObject({ message: "Você chegou ao nível 6.", skippedLlm: true, prompt: "" });
  expect(liveDecision(player, ["ouro parado alto"]).message).toBe("Você tem 1721 de ouro.");
});
