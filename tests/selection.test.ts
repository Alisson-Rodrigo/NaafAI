import { expect, it, vi } from "vitest";
import { SelectionService, type SelectionDependencies } from "../src/main/services/selection";
import { ChampionCatalog, savedRunes } from "../src/main/services/selection-data";
import { draftFromHistory } from "../src/core/extra/draft";
import type { DraftState } from "../src/shared/selection";
import type { MatchResult } from "../src/shared/match";

const history: MatchResult[] = [1, 2, 3].map((playedAt) => ({
  playedAt, duration: 1200, champion: "Lux", championId: 99, kda: "1/3/5", won: playedAt === 1,
  opponents: [103, 103, 55, 11].map(championId => ({ championId, champion: "test", kda: "1/2/3" })),
}));
const rune = (id: number) => ({ id, displayName: "Runa " + id });
function frame() {
  return { type: "api_response", activePlayerIndex: 0, data: {
    allPlayers: [{ championName: "Naafiri" }],
    activePlayer: { riotId: "Owner#BR1", fullRunes: {
      primaryRuneTree: rune(8000), secondaryRuneTree: rune(8300),
      generalRunes: [8010, 9111, 9104, 8014, 8304, 8347].map(rune),
      statRunes: [5005, 5008, 5001].map(rune),
    } },
  } };
}

function fixture() {
  const session = {
    gameId: 1234, localPlayerCellId: 1, timer: { phase: "FINALIZATION" },
    myTeam: [{ cellId: 1, championId: 950, summonerId: 123 }, { cellId: 2, championId: 0, championPickIntent: 666 }],
    theirTeam: [{ cellId: 6, championId: 55, puuid: "private-id" }, { cellId: 7, championId: 0, gameName: "hidden" }],
    bans: { myTeamBans: [11, 0, -1], theirTeamBans: [11] },
    actions: [[{ type: "ban", completed: true, championId: 17 }, { type: "pick", championId: 99, completed: false }]],
  };
  const self = { gameName: "Owner", tagLine: "BR1" };
  const request = vi.fn<SelectionDependencies["request"]>(async (_, route, method) => {
    if (method === "POST") return { id: 12 };
    if (route.endsWith("/session")) return session;
    if (route.endsWith("/current-summoner")) return self;
    return [99, 103, 55, 11];
  });
  const deps: SelectionDependencies = {
    request, locate: () => "fake-lockfile", playing: () => false,
    history: () => history, catalog: async () => new Map([[950, { id: 950, name: "Naafiri" }]]),
    saved: async (owner, champ) => savedRunes(frame(), owner, champ),
  };
  const service = new SelectionService(deps);
  const writes = () => request.mock.calls.filter(([, , method]) => method && method !== "GET");
  const read = async () => (await service.read()) as Extract<DraftState, { status: "selecting" }>;
  return { session, self, request, deps, service, read, writes };
}

it("projects public champions and completed bans without account data or intents", async () => {
  const { read, writes } = fixture();
  const board = await read();
  expect(board).toMatchObject({ phase: "finalizing", sample: 3, runeStatus: "ready", me: { name: "Naafiri" } });
  expect(board.bans.map(x => x.id)).toEqual([11, 17]);
  expect(board.allies.map(x => x.id)).toEqual([950]);
  expect(board.enemies.map(x => x.id)).toEqual([55]);
  expect(board.picks).toMatchObject([{ champion: { id: 99 }, wins: 1, games: 3 }]);
  expect(board.banOptions).toMatchObject([{ champion: { id: 103 }, wins: 1, games: 3 }]);
  expect(JSON.stringify(board)).not.toMatch(/fake-lockfile|Owner|private-id|hidden|pickIntent|666|summonerId|puuid/i);
  expect((await read()).runes?.ticket).toBe(board.runes?.ticket);
  expect(writes()).toEqual([]);
});

it("accepts an incomplete selection, empty history and unavailable catalog without inventing a player", async () => {
  const { deps, session, read, writes } = fixture();
  session.myTeam = [];
  deps.history = () => [];
  deps.catalog = async () => new Map();
  const state = await read();
  expect(state).toMatchObject({ status: "selecting", sample: 0, picks: [], banOptions: [], catalogAvailable: false });
  expect(state.me).toBeUndefined();
  expect(state.runes).toBeUndefined();
  expect(state.enemies[0].name).toBe("Campeão 55");
  expect(writes()).toEqual([]);
});

it("excludes unavailable choices and requires 3 distinct matches for ban options", () => {
  expect(draftFromHistory(history.slice(0, 2), []).bans).toEqual([]);
  expect(draftFromHistory(history, [99, 103, 55, 11])).toEqual({ picks: [], bans: [] });
  expect(draftFromHistory(history, [], new Set(), new Set())).toEqual({ picks: [], bans: [] });
  expect(draftFromHistory(history.map(m => ({ ...m, won: true })), []).bans).toEqual([]);
  const list = [1, 2, 3, 4, 5].map(championId => ({ ...history[0], championId }));
  expect(draftFromHistory(list, [1]).picks).toHaveLength(3);
});

it("stops when closed, outside selection, or in game", async () => {
  const { request, read, service, deps, writes } = fixture();
  request.mockRejectedValueOnce(new Error("LCU 404"));
  expect(await read()).toEqual({ status: "waiting" });
  const ticket = (await read()).runes!.ticket;
  deps.locate = () => undefined;
  request.mockClear();
  expect(await read()).toEqual({ status: "disconnected" });
  expect(await service.apply(ticket)).toBe("stale");
  deps.playing = () => true;
  expect(await read()).toEqual({ status: "playing" });
  expect(request).not.toHaveBeenCalled();
  expect(writes()).toEqual([]);
});

it("accepts one explicit confirmation and never forwards a renderer-supplied payload", async () => {
  const { read, service, writes } = fixture();
  const { ticket } = (await read()).runes!;
  expect(await service.apply({ ticket, method: "DELETE" })).toBe("stale");
  const first = service.apply(ticket);
  expect(await service.apply(ticket)).toBe("busy");
  expect(await first).toBe("created");
  expect(await service.apply(ticket)).toBe("stale");
  expect((await read()).runeStatus).toBe("created");
  expect(writes()).toEqual([["fake-lockfile", "/lol-perks/v1/pages", "POST", {
    name: "NaafAI · Naafiri", primaryStyleId: 8000, subStyleId: 8300, current: true,
    selectedPerkIds: [8010, 9111, 9104, 8014, 8304, 8347, 5005, 5008, 5001],
  }]]);
});

it.each(["champion", "account", "session", "tab", "client", "game"])("rejects a changed %s on confirmation", async change => {
  const { read, service, self, session, deps, writes } = fixture();
  const ticket = (await read()).runes!.ticket;
  if (change === "champion") session.myTeam[0].championId = 12;
  if (change === "account") self.tagLine = "OTHER";
  if (change === "session") session.gameId++;
  if (change === "tab") service.close();
  if (change === "client") deps.locate = () => undefined;
  if (change === "game") deps.playing = () => true;
  expect(await service.apply(ticket)).toBe("stale");
  expect(writes()).toHaveLength(0);
});

it.each([["LCU 400", "rejected"], ["network secret", "uncertain"]])("reports %s safely without automatic retry", async (error, result) => {
  const { request, service, read, writes, session, self } = fixture();
  const ticket = (await read()).runes!.ticket;
  request.mockResolvedValueOnce(self).mockResolvedValueOnce(session).mockRejectedValueOnce(new Error(error));
  expect(await service.apply(ticket)).toBe(result);
  expect(await service.apply(ticket)).toBe("stale");
  const state = await read();
  if (result === "uncertain") expect(state.runes).toBeUndefined();
  expect(writes()).toHaveLength(1);
});

it("blocks another account's runes and incomplete rune pages", () => {
  const data = frame();
  expect(savedRunes(data, "Other#BR1", "Naafiri")).toBeUndefined();
  expect(savedRunes(data, "Owner#BR1", "Ahri")).toBeUndefined();
  data.data.activePlayer.fullRunes.statRunes.pop();
  expect(savedRunes(data, "Owner#BR1", "Naafiri")).toBeUndefined();
});

it("caches Brazilian names, restricts icon URLs and falls back on network failures", async () => {
  const http = vi.fn().mockResolvedValueOnce(Response.json(["16.1.1"])).mockResolvedValueOnce(Response.json({
    data: { A: { id: "A", key: "1", name: "Campeã" }, bad: { id: "../x", key: "2", name: "invalid" } },
  }));
  const catalog = new ChampionCatalog(http);
  const list = await catalog.load();
  expect(await catalog.load()).toBe(list);
  expect(list.size).toBe(1);
  expect(list.get(1)?.icon).toBe("https://ddragon.leagueoflegends.com/cdn/16.1.1/img/champion/A.png");
  expect(http.mock.calls[1][0]).toContain("/data/pt_BR/champion.json");
  expect((await new ChampionCatalog(vi.fn().mockRejectedValue(new Error())).load()).size).toBe(0);
});

it("invalidates a confirmation when the tab is closed during preflight", async () => {
  const { read, service, request, writes, self } = fixture();
  const ticket = (await read()).runes!.ticket;
  const gate = Promise.withResolvers<unknown>();
  request.mockReturnValueOnce(gate.promise);
  const pending = service.apply(ticket);
  service.close();
  gate.resolve(self);
  expect(await pending).toBe("stale");
  expect(writes()).toHaveLength(0);
});

it("does not repeatedly scan missing recordings on each poll", async () => {
  const { read, deps } = fixture();
  deps.saved = vi.fn().mockResolvedValue(undefined);
  await read();
  await read();
  expect(deps.saved).toHaveBeenCalledTimes(1);
});
