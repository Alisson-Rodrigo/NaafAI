import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdirSync, writeFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IPC } from "../src/shared/channels";
import { registerIpcHandlers } from "../src/main/ipc/handlers";
import { alertsEnabled, getAll, getPublicConfig, initConfigStore, setPath } from "../src/main/services/config-service";
import { secretPaths } from "../src/main/services/secrets";

const state = vi.hoisted(() => ({
  speak: vi.fn(),
  playing: { gameDetected: false },
  review: undefined as undefined | { riotId: string; sessionId: string; abort: AbortController },
  dir: "", available: true, backend: "mock",
  handlers: new Map<string, (...args: any[]) => Promise<unknown>>(),
  send: vi.fn(),
}));
vi.mock("../src/core/voice", () => ({ speak: state.speak }));
vi.mock("../src/main/services/voice-list-service", () => ({
  listSystemVoices: async () => [{ id: "Maria Teste" }],
  listPiperVoices: async () => [{ id: "model.onnx" }],
  listElevenLabsVoices: async () => [],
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
vi.mock("../src/main/services/engine", () => ({ engine: { syncConfig: vi.fn(), engineState: state.playing, get finishedMatch() { return state.review; } } }));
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
  state.speak.mockReset().mockResolvedValue({ provider: "say", generateMs: 20 });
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

it("rejects forged selection requests and rune payloads from the renderer", async () => {
  const read = state.handlers.get(IPC.DRAFT_READ)!;
  await expect(read({ sender, senderFrame: { ...frame } })).rejects.toThrow("Origem");
  expect(await invoke(IPC.DRAFT_APPLY, { path: "/untrusted", method: "POST" })).toBe("stale");
  await invoke(IPC.DRAFT_CLOSE);
});

it("validates per-role goals and keeps them across restarts", async () => {
  const goals = { maxDeaths: 3, minCsPerMin: 6.5 };
  await invoke(IPC.CONFIG_SET, "goals.JUNGLE", goals);
  initConfigStore();
  expect(getAll().goals).toEqual({ JUNGLE: goals });
  for (const key of ["goals.__proto__", "goals.JUNGLE.maxDeaths", "goals.ANY", "goals"]) {
    await expect(invoke(IPC.CONFIG_SET, key, goals)).rejects.toThrow();
  }
  for (const value of [null, {}, { ...goals, maxDeaths: -1 }, { ...goals, minCsPerMin: Infinity }, { ...goals, extra: true }]) {
    await expect(invoke(IPC.CONFIG_SET, "goals.TOP", value)).rejects.toThrow();
  }
  expect(getAll().goals).toEqual({ JUNGLE: goals });
});

it("limits history IPC to recorded sessions after the game, including a game starting mid-read", async () => {
  const dir = join(state.dir, "game");
  mkdirSync(dir);
  setPath("logging.logsDir", state.dir);
  writeFileSync(join(dir, "session-id.jsonl"), JSON.stringify({
    ts: "2026-01-01T00:20:00Z", type: "api_response", gameTime: 1200, activePlayerIndex: 0,
    data: { gameData: { gameMode: "CLASSIC" }, allPlayers: [{ championName: "Ahri", team: "ORDER",
      scores: { kills: 3, deaths: 1, assists: 1, creepScore: 142 } }] },
  }));
  expect(await invoke(IPC.MATCH_LIST)).toMatchObject({ sessions: [{ sessionId: "id" }] });
  expect(await invoke(IPC.MATCH_GET, "id")).toMatchObject({ meta: { sessionId: "id" } });
  expect(await invoke(IPC.MATCH_GET, "../id")).toBeNull();
  expect(await invoke(IPC.MATCH_GET, undefined)).toBeNull();
  const pending = invoke(IPC.MATCH_LIST);
  state.playing.gameDetected = true;
  try {
    expect(await pending).toBeNull();
    expect(await invoke(IPC.MATCH_LIST)).toBeNull();
    expect(await invoke(IPC.MATCH_GET, "id")).toBeNull();
    expect(await invoke(IPC.MATCH_LAST)).toBeNull();
  } finally { state.playing.gameDetected = false; }
});

it("connects the manual Riot review to both local history and last match without another network request", async () => {
  const dir = join(state.dir, "game");
  mkdirSync(dir);
  setPath("logging.logsDir", state.dir);
  await invoke(IPC.CONFIG_SET, "riot.apiKey", "FICTICIA");
  const ts = "2026-01-05T14:20:00Z";
  const riotId = "Local#BR1";
  writeFileSync(join(dir, "session-review.jsonl"), JSON.stringify({
    ts, type: "api_response", gameTime: 1200, activePlayerIndex: 0,
    data: { gameData: { gameMode: "CLASSIC" }, activePlayer: { riotId }, allPlayers: [{ riotId,
      championName: "Ahri", team: "ORDER", scores: { kills: 3, deaths: 1, assists: 1, creepScore: 142 } }] },
  }));
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ puuid: "local-uuid" }))
    .mockResolvedValueOnce(Response.json(["BR1_123"]))
    .mockResolvedValueOnce(Response.json({ metadata: { matchId: "BR1_123" },
      info: { gameMode: "CLASSIC", gameDuration: 1200, gameEndTimestamp: Date.parse(ts), participants: [{
        championName: "Ahri", puuid: "local-uuid", teamId: 100, teamPosition: "MIDDLE",
        kills: 3, deaths: 1, assists: 1, win: false,
      }] },
    }));
  vi.stubGlobal("fetch", fetch);
  registerIpcHandlers({ webContents: sender } as any);
  state.review = { riotId, sessionId: "review", abort: new AbortController() };
  try {
    expect(await invoke(IPC.MATCH_LAST)).toMatchObject({ outcome: "unknown" });
    expect(fetch).not.toHaveBeenCalled();
    expect(await invoke(IPC.RIOT_HISTORY)).toMatchObject({ ok: true, matches: [{ won: false }] });
    expect(await invoke(IPC.MATCH_LIST)).toMatchObject({ sessions: [{ outcome: "loss", role: "MIDDLE", official: true }] });
    expect(await invoke(IPC.MATCH_LAST)).toMatchObject({ outcome: "loss" });
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally {
    state.review = undefined;
    vi.unstubAllGlobals();
  }
}, 10000);

const voice = { provider: "system", voice: "Maria Teste", speed: 0.9, pitch: -1, volume: 0.65 };

it("previews installed voices without committing changes or sending secrets to local synthesis", async () => {
  await invoke(IPC.CONFIG_SET, "tts.providers.elevenlabs.apiKey", "FICTICIA-VOICE");
  const before = disk();
  const result = await invoke(IPC.TTS_TEST, "system", "Teste.", voice);
  expect(result).toMatchObject({ ok: true });
  expect(state.speak).toHaveBeenCalledWith("Teste.", expect.objectContaining({
    ttsProvider: "say", ttsVoice: voice.voice, ttsPitch: -1, ttsVolume: 0.65, ttsSpeed: 0.9, elevenlabsApiKey: "",
  }));
  expect(disk()).toBe(before);
  expect(alertsEnabled()).toBe(false);
});

it("commits a profile atomically and preserves sealed credentials and disabled alerts on restart", async () => {
  await invoke(IPC.CONFIG_SET, "tts.providers.elevenlabs.apiKey", "FICTICIA-VOICE");
  await invoke(IPC.CONFIG_SET, "tts.profile", voice);
  initConfigStore();
  expect(getAll().tts).toMatchObject({
    activeProvider: "system", pitch: -1, speed: 0.9, volume: 0.65,
    providers: { system: { voice: voice.voice }, elevenlabs: { apiKey: "FICTICIA-VOICE" } },
  });
  expect(alertsEnabled()).toBe(false);
  expect(disk()).not.toContain("FICTICIA-VOICE");
  await invoke(IPC.CONFIG_SET, "tts.profile", { ...voice, provider: "piper", voice: "model.onnx", volume: 0 });
  expect(getAll().tts).toMatchObject({ activeProvider: "piper", volume: 0, providers: { piper: { modelPath: "model.onnx" } } });
});

it("rejects invalid or unavailable previews and profiles without changing any setting", async () => {
  const before = disk();
  for (const fields of [{ speed: 10 }, { volume: -0.5 }, { pitch: 0.2 }, { pitch: NaN }, { extra: true },
    { voice: "Unavailable" }, { provider: "piper", voice: "../fake.onnx" }, { provider: "elevenlabs", voice: "bad/id" }]) {
    const input = { ...voice, ...fields };
    await expect(invoke(IPC.CONFIG_SET, "tts.profile", input)).rejects.toThrow();
    expect(await invoke(IPC.TTS_TEST, input.provider, "Teste.", input)).toMatchObject({ ok: false });
  }
  expect(await invoke(IPC.TTS_TEST, "elevenlabs", "Teste.", voice)).toMatchObject({ ok: false });
  expect(await invoke(IPC.TTS_TEST, "system", "Teste.", { ...voice, volume: 0 })).toMatchObject({ ok: false });
  expect(state.speak).not.toHaveBeenCalled();
  expect(disk()).toBe(before);
});

it("uses a temporary ElevenLabs choice only after an explicit preview request", async () => {
  const before = disk();
  const preview = { ...voice, provider: "elevenlabs", voice: "voice_id_42" };
  await invoke(IPC.TTS_TEST, "elevenlabs", "Teste.", preview);
  expect(state.speak).toHaveBeenCalledWith("Teste.", expect.objectContaining({
    ttsProvider: "elevenlabs", elevenlabsVoiceId: "voice_id_42", ttsVolume: 0.65,
  }));
  expect(disk()).toBe(before);
});

it("blocks overlapping tests and recovers from a failed preview", async () => {
  state.speak.mockRejectedValueOnce(new Error("private-error"));
  const first = invoke(IPC.TTS_TEST, "system", "Um", voice);
  expect(await invoke(IPC.TTS_TEST, "system", "Dois", voice)).toMatchObject({ ok: false });
  expect(JSON.stringify(await first)).not.toContain("private-error");
  expect(await invoke(IPC.TTS_TEST, "system", "Três", voice)).toMatchObject({ ok: true });
  expect(state.speak).toHaveBeenCalledTimes(2);
});
