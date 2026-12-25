import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Engine } from "../src/main/services/engine";
import { initConfigStore } from "../src/main/services/config-service";
import { getSessionAnalysis } from "../src/core/match-analyzer";

const speak = vi.hoisted(() => vi.fn());
const local = vi.hoisted(() => vi.fn());
vi.mock("axios", () => ({ default: { get: async () => ({ data: [] }), create: () => ({ get: local }) } }));
vi.mock("electron", () => ({ app: { isPackaged: false, getAppPath: () => process.cwd() }, safeStorage: {} }));
vi.mock("electron-store", () => ({ default: class {
  store;
  constructor(opts: any) { this.store = structuredClone(opts.defaults); }
  get(key: string) { return this.store[key]; }
} }));
vi.mock("../src/main/lib/settings-bridge", () => ({ populateEnvFromConfig: vi.fn() }));
vi.mock("../src/core/voice", () => ({ speak }));

let engine: Engine;
let dir: string;
let config: ReturnType<typeof initConfigStore>["store"];
const frame = (gameTime = 1200, ended = false) => {
  const player = {
    riotIdGameName: "Player", riotIdTagLine: "BR1", team: "ORDER", championName: "Ahri", level: 12, items: [],
    scores: { kills: 5, deaths: 2, assists: 7, creepScore: 140 },
  };
  return {
    gameData: { gameTime },
    activePlayer: { riotId: "Player#BR1", currentGold: 820.4 },
    allPlayers: [{ ...player, team: "CHAOS", riotIdTagLine: "TAG", championName: "Lux" }, player],
    events: { Events: ended ? [{ EventName: "GameEnd", EventTime: gameTime, Result: "Win" }] : [] },
  };
};
async function tick(data?: ReturnType<typeof frame>, waitForAudio = true) {
  vi.setSystemTime(Date.now() + 5000);
  if (data) local.mockResolvedValueOnce({ data });
  else local.mockRejectedValueOnce({ code: "ECONNREFUSED" });
  await (engine as unknown as { tick(): Promise<void> }).tick();
  if (waitForAudio) await (engine as unknown as { playback: Promise<void> | null }).playback;
  return engine.engineState.currentMatch;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.stubGlobal("fetch", vi.fn());
  vi.spyOn(console, "log").mockImplementation(() => {});
  local.mockReset();
  speak.mockReset().mockResolvedValue({ provider: "piper", generateMs: 100, playMs: 900 });
  dir = mkdtempSync(join(tmpdir(), "naafai-current-"));
  config = initConfigStore().store;
  config.logging.logsDir = dir;
  engine = new Engine();
  await engine.start();
  expect(engine.engineState.status).toBe("waiting_for_game");
});
afterEach(() => {
  engine.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

it("keeps one local recording from the first frame through reconnect and repeated GameEnd", async () => {
  expect(await tick()).toEqual({ phase: "waiting" });
  const stats = { champion: "Ahri", gameTime: 1200, kda: "5/2/7", cs: 140, csPerMinute: 7, gold: 820, level: 12 };
  expect(await tick(frame())).toEqual({ phase: "live", stats });
  expect(JSON.stringify(engine.engineState)).not.toMatch(/Player|Lux|BR1/);
  expect(await tick()).toEqual({ phase: "interrupted", stats });
  expect(await tick()).toEqual({ phase: "interrupted", stats });
  expect(engine.finishedMatch).toBeUndefined();
  expect(await tick(frame(1215))).toMatchObject({ phase: "live", stats: { gameTime: 1215 } });
  expect(await tick(frame(1220, true))).toEqual({ phase: "ended", recorded: true, hasRiotId: true });
  const review = engine.finishedMatch!;
  await tick(frame(1220, true));
  expect(engine.finishedMatch).toBe(review);
  expect(engine.engineState).toMatchObject({ gameDetected: false, activeChampion: "", gameTime: 0 });
  const gameDir = join(dir, "game");
  expect(readdirSync(gameDir)).toHaveLength(1);
  expect(await getSessionAnalysis(gameDir, review.sessionId!)).toMatchObject({
    meta: { activeChampion: "Ahri", snapshotCount: 3, durationSeconds: 1220 },
    finalFrame: { activePlayer: { kills: 5 } },
  });
  expect(await tick(frame(0))).toMatchObject({ phase: "live", stats: { csPerMinute: 0 } });
  expect(review.abort.signal.aborted).toBe(true);
  expect(readdirSync(gameDir)).toHaveLength(2);
  expect(local).toHaveBeenCalledTimes(8);
  expect(fetch).not.toHaveBeenCalled();
});

it("ends after three misses without recording when logging is off", async () => {
  config.logging.logSnapshots = false;
  engine.syncConfig();
  expect(await tick(frame())).toMatchObject({ phase: "live" });
  await tick();
  await tick();
  expect(await tick()).toEqual({ phase: "ended", recorded: false, hasRiotId: true });
  expect(readdirSync(join(dir, "game"))).toHaveLength(0);
});

it("ignores ambiguous names and malformed scores, and splits a clock reset", async () => {
  const ambiguous = frame();
  ambiguous.activePlayer.riotId = "Player";
  Object.assign(ambiguous.activePlayer, { riotIdGameName: "Player" });
  expect(await tick(ambiguous)).toEqual({ phase: "waiting" });
  const invalid = frame();
  invalid.allPlayers[1].scores.creepScore = NaN;
  expect(await tick(invalid)).toEqual({ phase: "waiting" });
  await tick(frame());
  await tick(frame(8));
  expect(readdirSync(join(dir, "game"))).toHaveLength(2);
});

it("announces a greeting, level six and gold locally, with no repeat on the next reading", async () => {
  config.coach.tacticalAlerts = true;
  engine.syncConfig();
  expect(engine.engineState.alertsEnabled).toBe(true);
  const start = frame(4);
  start.allPlayers[1].level = 1;
  await tick(start);
  const level = frame(100);
  level.allPlayers[1].level = 6;
  await tick(level);
  const gold = frame(130);
  gold.allPlayers[1].level = 6;
  gold.activePlayer.currentGold = 1782.9;
  await tick(gold);
  await tick({ ...gold, gameData: { gameTime: 135 } });
  expect(speak.mock.calls.map(([text]) => text)).toEqual([
    expect.any(String), "Você chegou ao nível 6.", "Você tem 1782 de ouro.",
  ]);
  expect(engine.engineState.ttsStatus).toBe("idle");
  expect(fetch).not.toHaveBeenCalled();
});

it("reports a failed greeting without stopping match tracking or logging raw errors", async () => {
  config.coach.tacticalAlerts = true;
  engine.syncConfig();
  speak.mockRejectedValueOnce(new Error("private-detail"));
  const events: unknown[] = [];
  engine.on("event", event => events.push(event));
  await tick(frame(5));
  expect(engine.engineState).toMatchObject({ gameDetected: true, ttsStatus: "error", lastMessage: expect.any(String) });
  expect(engine.engineState.lastMessage.length).toBeGreaterThan(0);
  expect(events).toContainEqual(expect.objectContaining({ type: "tts_error" }));
  expect(JSON.stringify(events)).not.toContain("private-detail");
  expect(await tick(frame(15))).toMatchObject({ phase: "live" });
  expect(speak).toHaveBeenCalledTimes(1);
});

it("speaks the first early death, then combines the player's kill and an objective without stale repeats", async () => {
  config.coach.tacticalAlerts = true;
  engine.syncConfig();
  const snapshot = frame(1);
  const me = snapshot.allPlayers[1];
  me.level = 1;
  Object.assign(me.scores, { kills: 0, deaths: 0, assists: 0, creepScore: 0 });
  await tick(snapshot);
  snapshot.gameData.gameTime = 56;
  me.scores.deaths = 1;
  Object.assign(me, { isDead: true, respawnTimer: 35 });
  await tick(snapshot);
  expect(speak).toHaveBeenLastCalledWith("Primeira morte. Você volta em cerca de 35 segundos.");
  Object.assign(me, { isDead: false, respawnTimer: 0 });
  snapshot.gameData.gameTime = 96;
  await tick(snapshot);
  expect(speak).toHaveBeenLastCalledWith(expect.stringContaining("voltou à partida"));
  snapshot.gameData.gameTime = 260;
  await tick(snapshot);
  snapshot.gameData.gameTime = 277;
  me.scores.kills = 1;
  await tick(snapshot);
  expect(speak).toHaveBeenLastCalledWith("Primeiro abate! O dragão nasce em cerca de 30 segundos.");
  const count = speak.mock.calls.length;
  snapshot.gameData.gameTime = 282;
  await tick(snapshot);
  expect(speak).toHaveBeenCalledTimes(count);
  expect(fetch).not.toHaveBeenCalled();
});

it("tracks the game while a long voice line plays and honors muted categories", async () => {
  config.coach.tacticalAlerts = true;
  config.messages.objetivo.enabled = false;
  engine.syncConfig();
  const voice = Promise.withResolvers<unknown>();
  speak.mockReturnValueOnce(voice.promise);
  await tick(frame(5), false);
  expect(engine.engineState.ttsStatus).toBe("speaking");
  await tick(frame(10), false);
  expect(engine.engineState.gameTime).toBe(10);
  expect(speak).toHaveBeenCalledTimes(1);
  voice.resolve({ provider: "piper", generateMs: 50, playMs: 5600 });
  await (engine as unknown as { playback: Promise<void> }).playback;
  const action = frame(240);
  action.allPlayers[1].scores.assists++;
  await tick(action);
  expect(speak).toHaveBeenLastCalledWith("Com essa assistência, você participou de 13 abates.");
  expect(speak.mock.calls.flat().join(" ")).not.toContain("dragão");
  await tick(frame(245, true));
  expect(speak).toHaveBeenLastCalledWith("Vitória! Boa partida.");
});

it("announces the side and lane of a destroyed tower, then a captured objective", async () => {
  config.coach.tacticalAlerts = true;
  engine.syncConfig();
  await tick(frame(1));
  const match = frame(150);
  const events = match.events.Events as unknown[];
  events.push({ EventID: 1, EventName: "TurretKilled", EventTime: 148, TurretKilled: "Turret_TOrder_L1_P3_42" });
  await tick(match);
  expect(speak).toHaveBeenLastCalledWith("Caiu nossa torre do meio.");
  events.push({ EventID: 2, EventName: "DragonKill", EventTime: 170 });
  match.gameData.gameTime = 172;
  await tick(match);
  expect(speak).toHaveBeenLastCalledWith("O dragão foi abatido.");
  expect(fetch).not.toHaveBeenCalled();
});

it("compares a minute of CS and discards comparisons across a reset or a long interruption", async () => {
  const { FarmPace } = await import("../src/core/live-alerts");
  const pace = new FarmPace();
  for (let t = 0; t < 60; t += 5) expect(pace.read(t, 20)).toBe(t === 55 ? 20 : undefined);
  expect(pace.read(60, 30)).toBe(20);
  expect(pace.read(105, 32)).toBeUndefined();
  expect(pace.read(2, 0)).toBeUndefined();
});

it("keeps coaching in text when muted without starting synthesis", async () => {
  config.coach.tacticalAlerts = true;
  config.tts.volume = 0;
  engine.syncConfig();
  await tick(frame(4));
  expect(engine.engineState.lastMessage.length).toBeGreaterThan(0);
  expect(engine.engineState).toMatchObject({ voiceMuted: true, ttsStatus: "idle", alertsEnabled: true });
  expect(speak).not.toHaveBeenCalled();
});
