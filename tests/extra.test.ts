import { describe, expect, it } from "vitest";
import { suggestBans, suggestPicks } from "../src/core/extra/draft";
import { isTilting } from "../src/core/extra/goals";
import { parseLockfile } from "../src/core/extra/lcu";
import { summarizeFinishedMatch } from "../src/core/extra/scouting";

describe("extras", () => {
  it("draft e metas", () => {
    const pool = [{ championId: 1, games: 1, wins: 1 }, { championId: 2, games: 30, wins: 20 }];
    expect(suggestPicks(pool, [])[0].championId).toBe(2);
    expect(suggestBans(pool)[0].championId).toBe(2);
    expect(isTilting(Array(3).fill({ win: false }))).toBe(true);
  });
  it("lockfile", () => {
    expect(parseLockfile("LeagueClient:1:5000:abc:https")).toEqual({ port: 5000, password: "abc" });
  });
  it("revisão pós-jogo exclui jogadores ocultos e não atribui elo", () => {
    const player = { championName: "Ahri", teamId: 100, puuid: "me", kills: 3, deaths: 1, assists: 4, win: true };
    const match = { metadata: { matchId: "BR1_1" }, info: {
      gameEndTimestamp: 1700000000000, gameDuration: 1200,
      participants: [player, { ...player, teamId: 200, puuid: null },
        { ...player, teamId: 200, puuid: "hidden" },
        { ...player, teamId: 200, puuid: "other", riotIdGameName: "Visible", riotIdTagline: "BR1", championName: "Lux", win: false }],
    }};
    expect(summarizeFinishedMatch(match, "me", "BR1_1")?.opponents).toEqual([{ champion: "Lux", kda: "3/1/4" }]);
    expect(summarizeFinishedMatch(match, "missing", "BR1_1")).toBeNull();
    expect(summarizeFinishedMatch(match, "me", "BR1_2")).toBeNull();
    match.info.gameEndTimestamp = 0;
    expect(summarizeFinishedMatch(match, "me", "BR1_1")).toBeNull();
  });
});
