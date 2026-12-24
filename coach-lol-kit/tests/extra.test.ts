import { describe, expect, it } from "vitest";
import { suggestBans, suggestPicks } from "../src/core/extra/draft";
import { isTilting } from "../src/core/extra/goals";
import { parseLockfile } from "../src/core/extra/lcu";
import { RiotApi } from "../src/core/extra/riot-api";
import { averageTier, scoutEnemies } from "../src/core/extra/scouting";

describe("extras", () => {
  it("draft e metas", () => {
    const pool = [{ championId: 1, games: 1, wins: 1 }, { championId: 2, games: 30, wins: 20 }];
    expect(suggestPicks(pool, [])[0].championId).toBe(2);
    expect(suggestBans(pool)[0].championId).toBe(2);
    expect(isTilting(Array(3).fill({ win: false }))).toBe(true);
  });
  it("lockfile e elo médio", () => {
    expect(parseLockfile("LeagueClient:1:5000:abc:https")).toEqual({ port: 5000, password: "abc" });
    expect(averageTier(["GOLD", "EMERALD", null])).toBe("PLATINUM");
  });
  it("scouting ignora jogadores ocultos", async () => {
    const http = (async (url: string) => {
      const body = url.includes("spectator")
        ? { participants: [{ puuid: "me", teamId: 100, championId: 1 }, { puuid: null, teamId: 200, championId: 2 }, { puuid: "e", teamId: 200, championId: 3 }] }
        : url.includes("league") ? [{ queueType: "RANKED_SOLO_5x5", tier: "GOLD", rank: "I" }] : [{ championId: 9 }];
      return new Response(JSON.stringify(body));
    }) as typeof fetch;
    const r = await scoutEnemies(new RiotApi("k", "br1", "americas", http, 0), "me");
    expect(r.enemies).toEqual([{ championId: 3, tier: "GOLD", offMain: true }]);
  });
});
