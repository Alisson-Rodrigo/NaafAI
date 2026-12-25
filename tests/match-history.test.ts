import { beforeEach, afterEach, it, expect } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkGoals } from "../src/core/extra/goals";
import { getSessionAnalysis, listSessionSummaries } from "../src/core/match-analyzer";
import { associateResults, localHistory, sessionDetail } from "../src/main/services/match-history";
import { normalizeMatchData } from "../src/renderer/pages/MatchAnalysis";
import type { MatchResult } from "../src/shared/match";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "naafai-history-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });
const owner = "Teste#BR1";
const base = Date.UTC(2026, 5, 2, 18);
const file = (id: string) => join(dir, "session-" + id + ".jsonl");
function frame(id: string, index: number, result = "", mode = "CLASSIC", riotId = owner) {
  const player = { riotId, position: "MIDDLE", championName: "Ahri", team: "ORDER",
    scores: { kills: 22, deaths: 4, assists: 5, creepScore: 140 } };
  return {
    ts: new Date(base - index * 3600000).toISOString(), sessionId: id, type: "api_response", gameTime: 1200,
    activePlayerIndex: 0 as number | undefined, data: {
      gameData: { gameMode: mode }, activePlayer: { riotId }, allPlayers: [player],
      events: { Events: result ? [{ EventName: "GameEnd", Result: result }] : [] },
    },
  };
}
const add = (id: string, index: number, result = "", mode?: string, riotId?: string) =>
  writeFile(file(id), JSON.stringify(frame(id, index, result, mode, riotId)));
const official: MatchResult = { matchId: "BR1_12", champion: "Ahri", playedAt: base, gameMode: "CLASSIC",
  duration: 1200, won: true, role: "TOP", opponents: [], kda: "22/4/5" };
const confirm = (games = [official], account = owner) =>
  associateResults(dir, account, games, new AbortController().signal);

it.each([
  [140, 20, 4, true, true], [139, 20, 4, true, false], [140, 0, 5, false, false],
  [0, 0, 0, true, false], [141, 20, 5, false, true],
] as const)("checks %i CS in %i min with %i deaths before rounding", (cs, minutes, deaths, okDeaths, okCs) => {
  expect(checkGoals({ cs, deaths, minutes })).toEqual({ deaths: okDeaths, cs: okCs });
});

it("lists missing directories as empty and rejects paths outside the session directory", async () => {
  expect((await localHistory(join(dir, "missing"))).sessions).toEqual([]);
  await expect(getSessionAnalysis(dir, "../bad")).rejects.toThrow();
  expect(await sessionDetail(dir, "../bad")).toBeNull();
});

it("recovers old logs, multiblock UTF-8 frames and a truncated tail, excluding ambiguous and broken files", async () => {
  const old = frame("old", 0);
  old.activePlayerIndex = undefined;
  await writeFile(file("old"), JSON.stringify({ ...old, pad: "á".repeat(150000) }) + '\n{"partial');
  old.data.allPlayers.push(old.data.allPlayers[0]);
  await writeFile(file("ambiguous"), JSON.stringify(old));
  await writeFile(file("broken"), "bad\nnull");
  const result = await localHistory(dir);
  expect(result.skipped).toBe(2);
  expect(result.sessions).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain(owner);
  expect(await listSessionSummaries(dir)).toMatchObject([{ sessionId: "old" }]);
  expect(await sessionDetail(dir)).toMatchObject({ meta: { activeChampion: "Ahri" }, outcome: "unknown" });
});

it("does not classify a lopsided score as victory and keeps the selected detail consistent", async () => {
  await add("first", 1, "Lose");
  await add("last", 0);
  expect(normalizeMatchData(await sessionDetail(dir))?.outcome).toBe("unknown");
  expect(normalizeMatchData(await sessionDetail(dir, "first"))?.outcome).toBe("loss");
  expect(await sessionDetail(dir, "missing")).toBeNull();
});

it("groups a split game and a copy, skips practice and suggests a break only for the same account", async () => {
  await add("third", 3, "Lose");
  await add("second", 2, "Lose");
  await add("practice", 1, "Lose", "PRACTICETOOL");
  await add("other", 0, "Lose", "CLASSIC", "Outra#BR1");
  const split = frame("split", 2);
  split.gameTime = 1196;
  await writeFile(file("split"), JSON.stringify(split));
  await writeFile(file("copy"), await readFile(file("second")));
  const result = await localHistory(dir, {}, owner);
  expect(result).toMatchObject({ suggestPause: false, duplicates: 2 });
  expect(result.sessions.map(r => r.outcome)).toEqual(["loss", "training", "loss", "loss"]);
  await add("latest", 0, "Lose");
  expect((await localHistory(dir, {}, owner)).suggestPause).toBe(true);
  expect((await localHistory(dir, {}, "Outra#BR1")).suggestPause).toBe(false);
});

it.each(["Win", ""])("interrupts a losing streak on victory or missing confirmation (%s)", async result => {
  for (let i = 0; i < 5; i++) await add(String(i), i, i === 1 ? result : "Lose");
  expect((await localHistory(dir)).suggestPause).toBe(false);
});

it("stores only a compact confirmation, without modifying the session or persisting a Riot ID", async () => {
  await add("one", 0);
  const before = await readFile(file("one"), "utf8");
  await confirm([official], owner.toLowerCase());
  await confirm();
  expect(await readFile(file("one"), "utf8")).toBe(before);
  const saved = await readFile(join(dir, "match-results.json"), "utf8");
  expect(saved).not.toContain(owner);
  expect(JSON.parse(saved)).toHaveLength(1);
  expect((await localHistory(dir)).sessions).toMatchObject([{ outcome: "win", official: true, role: "TOP" }]);
  expect(await sessionDetail(dir, "one")).toMatchObject({ outcome: "win" });
  await add("one", 2);
  expect((await localHistory(dir)).sessions[0].outcome).toBe("unknown");
});

it("keeps unmatched, ambiguous, canceled and practice results out of the confirmation file", async () => {
  await add("one", 0);
  await add("practice", 0, "", "PRACTICETOOL");
  await confirm([official], "Teste#BR2");
  await confirm([{ ...official, gameMode: "PRACTICETOOL" }]);
  await confirm([{ ...official, champion: "Lux" }]);
  await confirm([{ ...official, duration: 1800 }]);
  await confirm([{ ...official, playedAt: base + 3600000 }]);
  await confirm([official, { ...official, matchId: "BR1_2" }]);
  await associateResults(dir, owner, [official], AbortSignal.abort());
  await expect(readFile(join(dir, "match-results.json"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("retains local history and protects an unreadable result file from overwrites", async () => {
  await add("one", 0, "Win");
  await writeFile(join(dir, "match-results.json"), "broken");
  await expect(confirm()).rejects.toThrow();
  expect(await localHistory(dir)).toMatchObject({ resultsUnavailable: true, sessions: [{ outcome: "win" }] });
  expect(await readFile(join(dir, "match-results.json"), "utf8")).toBe("broken");
});

it("retains the verified copy if a duplicate is added and another file is trimmed", async () => {
  await add("verified", 0);
  await confirm();
  await writeFile(file("copy"), await readFile(file("verified")));
  const split = frame("partial", 0);
  split.gameTime = 1199;
  await writeFile(file("partial"), JSON.stringify(split));
  const history = await localHistory(dir);
  expect(history.duplicates).toBe(2);
  expect(history.sessions).toMatchObject([{ sessionId: "verified", outcome: "win", official: true }]);
  expect(await sessionDetail(dir)).toMatchObject({ outcome: "win" });
});
