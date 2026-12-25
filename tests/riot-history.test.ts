import { expect, it, vi } from "vitest";
import { RiotHistory } from "../src/main/services/riot-history";

const load = (history: RiotHistory, signal = new AbortController().signal) =>
  history.load("Player 1#BR1", "ficticia", "br1", signal);

it("uses only account and completed match routes, without returning names, keys, or PUUIDs", async () => {
  const http = vi.fn()
    .mockResolvedValueOnce(Response.json({ puuid: "private-id" }))
    .mockResolvedValueOnce(Response.json(["BR1_12", "EUW1_3", "../bad"]))
    .mockResolvedValueOnce(Response.json({
      metadata: { matchId: "BR1_12" },
      info: { gameEndTimestamp: 1700000000000, gameDuration: 1200, participants: [
        { teamId: 100, puuid: "private-id", championName: "Ahri", kills: 5, deaths: 2, assists: 7, win: true },
      ] },
    }));
  const result = await load(new RiotHistory(http, 0));
  expect(http.mock.calls.map(([url]) => url)).toEqual([
    "https://americas.api.riotgames.com/riot/account/v1/accounts/by-riot-id/Player%201/BR1",
    "https://americas.api.riotgames.com/lol/match/v5/matches/by-puuid/private-id/ids?count=3",
    "https://americas.api.riotgames.com/lol/match/v5/matches/BR1_12",
  ]);
  expect(result).toMatchObject({ ok: true, matches: [{ champion: "Ahri", kda: "5/2/7", won: true }] });
  expect(JSON.stringify(result)).not.toMatch(/private-id|Player|ficticia/);
});

it.each([[401, "invalid"], [403, "invalid"], [404, "missing"], [503, "network"]] as const)(
  "maps HTTP %i to a safe status", async (status, reason) => {
    const http = vi.fn().mockResolvedValue(new Response("sensitive", { status }));
    expect(await load(new RiotHistory(http, 0))).toEqual({ ok: false, reason });
  });

it("respects Retry-After across new requests and prevents concurrent calls", async () => {
  const http = vi.fn().mockResolvedValue(new Response("", { status: 429, headers: { "retry-after": "10" } }));
  const history = new RiotHistory(http, 0);
  const first = load(history);
  expect(await load(history)).toEqual({ ok: false, reason: "busy" });
  expect(await first).toEqual({ ok: false, reason: "limit" });
  expect(await load(history)).toEqual({ ok: false, reason: "limit" });
  expect(http).toHaveBeenCalledTimes(1);
});

it("never sends a request without a key or after the next match starts", async () => {
  const http = vi.fn();
  const history = new RiotHistory(http, 0);
  const controller = new AbortController();
  expect(await history.load("Player#BR1", "", "br1", controller.signal)).toEqual({ ok: false, reason: "key" });
  const pending = load(history, controller.signal);
  controller.abort();
  expect(await pending).toEqual({ ok: false, reason: "unavailable" });
  expect(http).not.toHaveBeenCalled();
});

it("shares distinct post-game results only with the same account and platform until reset", async () => {
  const http = vi.fn(async (url: string) => {
    if (url.includes("by-riot-id")) return Response.json({ puuid: "own" });
    if (url.includes("by-puuid")) return Response.json(["BR1_35"]);
    const participant = { teamId: 100, championId: 99, puuid: "own", championName: "Lux", kills: 3, deaths: 2, assists: 5, win: true };
    return Response.json({
      metadata: { matchId: "BR1_35" },
      info: { gameEndTimestamp: 1720000000000, gameDuration: 1220, participants: [
        participant, { ...participant, teamId: 200, puuid: "opponent", championId: 55, championName: "Katarina",
          riotIdGameName: "Private", riotIdTagline: "BR1", win: false },
      ] },
    });
  });
  const history = new RiotHistory(http, 0);
  await load(history);
  await load(history);
  const matches = history.forDraft("Player 1#BR1", "br1");
  expect(matches).toHaveLength(1);
  expect(matches[0]).toMatchObject({ championId: 99, opponents: [{ championId: 55 }] });
  expect(JSON.stringify(matches)).not.toMatch(/Private|puuid|ficticia/);
  expect(history.forDraft("Player 1#BR1", "na1")).toEqual([]);
  expect(history.forDraft("Player 2#BR1", "br1")).toEqual([]);
  history.clear();
  expect(history.forDraft("Player 1#BR1", "br1")).toEqual([]);
});
