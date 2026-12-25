import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IPC } from "../src/shared/channels";
import { registerIpcHandlers } from "../src/main/ipc/handlers";
import { alertsEnabled, getAll, getPublicConfig, initConfigStore } from "../src/main/services/config-service";
import { secretPaths } from "../src/main/services/secrets";

const state = vi.hoisted(() => ({
  dir: "", available: true, backend: "mock",
  handlers: new Map<string, (...args: any[]) => Promise<unknown>>(),
  send: vi.fn(),
}));
vi.mock("electron", () => ({
  ipcMain: { handle: (name: string, fn: any) => state.handlers.set(name, fn) },
  app: {}, dialog: {},
  safeStorage: {
    isEncryptionAvailable: () => state.available,
    getSelectedStorageBackend: () => state.backend,
    encryptString: (s: string) => {
      if (s === "falha-ficticia") throw new Error(s);
      return Buffer.from("mock:" + s);
    },
    decryptString: (b: Buffer) => {
      if (!b.toString().startsWith("mock:")) throw new Error("inválido");
      return b.toString().slice(5);
    },
  },
}));
// Keep the real on-disk store, using a disposable profile outside Electron.
vi.mock("electron-store", async importOriginal => {
  const { default: Store } = await importOriginal<typeof import("electron-store")>();
  return { default: class extends Store {
    constructor(opts: any) { super({ ...opts, cwd: state.dir, projectVersion: "1.0.2" }); }
  } };
});
vi.mock("../src/main/services/engine", () => ({ engine: { syncConfig: vi.fn() } }));
const frame = { url: "http://localhost:5173/#settings" };
const sender = { mainFrame: frame, send: state.send };
const event = { sender, senderFrame: frame };
const invoke = (channel: string, ...args: unknown[]) => state.handlers.get(channel)!(event, ...args);
const disk = () => readFileSync(join(state.dir, "config.json"), "utf8");
const field = (data: any, key: string) => key.split(".").reduce((obj, part) => obj[part], data);

beforeEach(() => {
  state.dir = mkdtempSync(join(tmpdir(), "naafai-config-"));
  state.available = true;
  state.backend = "mock";
  state.send.mockClear();
  vi.stubEnv("ELECTRON_RENDERER_URL", "http://localhost:5173");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  initConfigStore();
  registerIpcHandlers({ webContents: sender } as any);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(state.dir, { force: true, recursive: true });
});

it.each(secretPaths)("saves, reopens, replaces and removes %s without echoing it", async path => {
  await invoke(IPC.CONFIG_SET, path, "FICTICIA-98765");
  expect(disk()).not.toContain("FICTICIA");
  initConfigStore();
  expect(field(getAll(), path)).toBe("FICTICIA-98765");
  const ui = await invoke(IPC.CONFIG_GET);
  expect(field(ui, path)).toBe("");
  expect(field(ui, path.replace("apiKey", "hasApiKey"))).toBe(true);
  expect(JSON.stringify(ui)).not.toMatch(/FICTICIA|naafai:s1/);
  await invoke(IPC.CONFIG_SET, path, "FICTICIA-12345");
  expect(field(getAll(), path)).toBe("FICTICIA-12345");
  expect(state.send).toHaveBeenCalledWith(IPC.CONFIG_CHANGED, { path });
  expect(JSON.stringify([state.send, console.log, console.error, console.warn].map(fn => vi.mocked(fn).mock.calls)))
    .not.toMatch(/FICTICIA|98765|12345|naafai:s1/);
  await invoke(IPC.CONFIG_SET, path, "");
  initConfigStore();
  expect(field(getAll(), path)).toBe("");
  expect(field(getPublicConfig(), path.replace("apiKey", "hasApiKey"))).toBe(false);
});

it("migrates legacy keys together only once", () => {
  const store = initConfigStore();
  store.set("llm.providers.openai.apiKey", "FICTICIA-a");
  store.set("tts.providers.elevenlabs.apiKey", "FICTICIA-b");
  initConfigStore();
  const sealed = disk();
  expect(sealed).not.toContain("FICTICIA");
  initConfigStore();
  expect(disk()).toBe(sealed);
  expect(getAll().llm.providers.openai.apiKey).toBe("FICTICIA-a");
  expect(getAll().tts.providers.elevenlabs.apiKey).toBe("FICTICIA-b");
});

it("preserves legacy data on a failed migration and blocks its use", () => {
  const store = initConfigStore();
  store.set("llm.providers.zai.apiKey", "FICTICIA-a");
  store.set("riot.apiKey", "falha-ficticia");
  const before = disk();
  initConfigStore();
  expect(disk()).toBe(before);
  expect(getPublicConfig().credentialsLocked).toBe(true);
  expect(getAll().llm.providers.zai.apiKey).toBe("");
  expect(JSON.stringify([getPublicConfig(), vi.mocked(console.warn).mock.calls])).not.toMatch(/FICTICIA|falha-ficticia/);
});

it("blocks writes with storage offline and keeps the previous key", async () => {
  await invoke(IPC.CONFIG_SET, "riot.apiKey", "FICTICIA-original");
  const before = disk();
  state.available = false;
  await expect(invoke(IPC.CONFIG_SET, "riot.apiKey", "FICTICIA-nova")).rejects.toThrow("operação");
  expect(disk()).toBe(before);
  expect(getAll().riot?.apiKey).toBe("");
  expect(getPublicConfig().credentialsLocked).toBe(true);
  state.available = true;
  expect(getAll().riot?.apiKey).toBe("FICTICIA-original");
});

it.runIf(process.platform === "linux")("rejects basic_text on Linux", async () => {
  state.backend = "basic_text";
  await expect(invoke(IPC.CONFIG_SET, "riot.apiKey", "FICTICIA")).rejects.toThrow();
  expect(disk()).not.toContain("FICTICIA");
});

it("limits IPC to the trusted top frame and refuses endpoint or object replacement", async () => {
  const get = state.handlers.get(IPC.CONFIG_GET)!;
  await expect(get({ sender, senderFrame: { ...frame } })).rejects.toThrow("Origem");
  const remote = { url: "https://example.invalid/" };
  await expect(get({ sender: { ...sender, mainFrame: remote }, senderFrame: remote })).rejects.toThrow("Origem");
  const original = frame.url;
  try {
    frame.url = "https://example.invalid/";
    await expect(get(event)).rejects.toThrow("Origem");
  } finally { frame.url = original; }
  for (const key of ["llm.providers.openai.endpoint", "llm", "coach.tacticalAlerts", "riot", "messages"]) {
    await expect(invoke(IPC.CONFIG_SET, key, { apiKey: "FICTICIA" })).rejects.toThrow();
  }
  expect(state.send).not.toHaveBeenCalled();
  expect(alertsEnabled()).toBe(false);
  await invoke(IPC.CONFIG_SET, "coach.tacticalAlerts", true);
  expect(alertsEnabled()).toBe(true);
  await invoke(IPC.CONFIG_RESET);
  expect(alertsEnabled()).toBe(false);
});

it("rejects a supplied identity and untrusted platform before history access", async () => {
  expect(await invoke(IPC.RIOT_HISTORY, "Someone#BR1")).toEqual({ ok: false, reason: "unavailable" });
  await expect(invoke(IPC.CONFIG_SET, "riot.platform", "br1.example")).rejects.toThrow();
  await invoke(IPC.CONFIG_SET, "riot.platform", "euw1");
  expect(getPublicConfig().riot?.platform).toBe("euw1");
});
