import React from "react";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GameSnapshot, SnapshotPlayer } from "../src/core/types";
import type { ItemCatalog } from "../src/core/ddragon";
import { TacticalCoach, analyzeEnemyThreats, detectArchetype, estimatePlayerGold } from "../src/core/extra/tactical-coach";
import { loadBuildHistory } from "../src/main/services/build-history";
import * as configService from "../src/main/services/config-service";
import { MatchPanel } from "../src/renderer/pages/CurrentMatch";

function player(overrides: Partial<SnapshotPlayer> = {}): SnapshotPlayer {
  return {
    summonerName: "Player#BR1",
    championName: "Jinx",
    level: 8,
    kills: 2,
    deaths: 1,
    assists: 2,
    creepScore: 80,
    currentGold: 0,
    items: [{ id: 3031, name: "Gume do Infinito" }],
    position: "BOTTOM",
    wardScore: 6,
    ...overrides,
  };
}

const catalog: ItemCatalog = new Map([
  ["3031", { name: "Gume do Infinito", tags: ["Damage", "CriticalStrike"], gold: { total: 3450 } }],
  ["3006", { name: "Grevas do Berserker", tags: ["Boots", "AttackSpeed"], gold: { total: 1100 } }],
  ["3123", { name: "Chamado do Carrasco", tags: ["Damage"], gold: { total: 800 } }],
  ["3033", { name: "Lembrete Mortal", tags: ["Damage", "ArmorPenetration"], gold: { total: 3200 } }],
  ["3036", { name: "Lembranças do Lorde Dominik", tags: ["Damage", "ArmorPenetration"], gold: { total: 3000 } }],
  ["3157", { name: "Ampulheta de Zhonya", tags: ["SpellDamage", "Armor"], gold: { total: 3250 } }],
  ["3075", { name: "Armadura de Espinhos", tags: ["Armor", "Health"], gold: { total: 2450 } }],
  ["3068", { name: "Égide de Fogo Solar", tags: ["Health", "Armor"], gold: { total: 2700 } }],
  ["3165", { name: "Morellonomicon", tags: ["SpellDamage", "Health"], gold: { total: 2850 } }],
]);

function makeSnapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  const me = player({ summonerName: "Me#BR1", championName: "Jinx", position: "BOTTOM", level: 9, kills: 4, deaths: 0, assists: 2, creepScore: 100 });
  const allyJg = player({ summonerName: "AllyJg#BR1", championName: "Vi", position: "JUNGLE", level: 8, items: [] });
  const enemyAdc = player({ summonerName: "EnemyAdc#BR1", championName: "Samira", position: "BOTTOM", level: 7, kills: 0, deaths: 4, assists: 0, creepScore: 50, items: [] });
  const enemyJg = player({ summonerName: "EnemyJg#BR1", championName: "Lee Sin", position: "JUNGLE", level: 7, kills: 1, deaths: 1, assists: 1, items: [] });
  const enemyTop = player({ summonerName: "EnemyTop#BR1", championName: "Aatrox", position: "TOP", level: 8, items: [] });
  const enemyMid = player({ summonerName: "EnemyMid#BR1", championName: "Zed", position: "MIDDLE", level: 8, items: [] });
  const enemySup = player({ summonerName: "EnemySup#BR1", championName: "Soraka", position: "UTILITY", level: 6, items: [] });
  return {
    gameTime: 600,
    activePlayerName: "Me#BR1",
    activePlayerChampion: "Jinx",
    activePlayerLevel: 9,
    activePlayerIsDead: false,
    activePlayerRespawnTimer: 0,
    activePlayerGold: 1200,
    activePlayerTeam: "ORDER",
    activePlayerKda: "4/0/2",
    activePlayerPosition: "BOTTOM",
    activePlayerCs: 100,
    alliedPlayers: [me, allyJg],
    enemyPlayers: [enemyAdc, enemyJg, enemyTop, enemyMid, enemySup],
    events: [],
    ...overrides,
  };
}

describe("tactical coach", () => {
  it("estimates gold from Data Dragon item prices and score", () => {
    expect(estimatePlayerGold(player(), catalog, 950)).toBe(4400);
    expect(estimatePlayerGold(player({ kills: 3, assists: 2, creepScore: 100, items: [] }), catalog)).toBe(3300);
  });

  it("detects champion archetype and enemy threats from visible Tab data", () => {
    expect(detectArchetype("Jinx", "BOTTOM", [{ id: 3031 }], catalog)).toBe("adc");
    expect(detectArchetype("Lux", "MIDDLE", [{ id: 3157 }], catalog)).toBe("mage");
    expect(detectArchetype("Ornn", "TOP", [{ id: 3068 }], catalog)).toBe("tank");

    const threats = analyzeEnemyThreats(makeSnapshot(), catalog);
    expect(threats.tags.has("healing")).toBe(true);
    expect(threats.labels).toContain("Cura pesada");
  });

  it("reports when player is stronger or weaker than lane opponent and suggests affordable anti-heal", () => {
    const coach = new TacticalCoach();
    const ahead = coach.evaluate(makeSnapshot(), { catalog, goldThreshold: 1000 });
    expect(ahead.state.laneMatchup?.verdict).toBe("ahead");
    expect(ahead.state.laneMatchup?.goldDiff).toBeGreaterThan(2000);
    expect(ahead.state.recommended[0]).toMatchObject({ id: "3123", name: "Chamado do Carrasco", affordable: true });
    expect(ahead.voiceAlerts.some(a => a.kind === "power" && a.text.includes("mais forte que Samira"))).toBe(true);
    expect(ahead.voiceAlerts.some(a => a.kind === "buy" && a.text.includes("Chamado do Carrasco"))).toBe(true);

    const behindSnap = makeSnapshot({
      gameTime: 780,
      activePlayerLevel: 6,
      activePlayerGold: 300,
      alliedPlayers: [player({ summonerName: "Me#BR1", championName: "Jinx", position: "BOTTOM", level: 6, kills: 0, deaths: 4, assists: 0, creepScore: 40, items: [] })],
      enemyPlayers: [
        player({ summonerName: "EnemyAdc#BR1", championName: "Samira", position: "BOTTOM", level: 9, kills: 5, deaths: 0, assists: 1, creepScore: 110, items: [{ id: 3031, name: "Gume do Infinito" }] }),
      ],
    });
    const behind = coach.evaluate(behindSnap, { catalog });
    expect(behind.state.laneMatchup?.verdict).toBe("behind");
    expect(behind.voiceAlerts.some(a => a.kind === "power" && a.text.includes("Samira está mais forte"))).toBe(true);
  });

  it("alerts enemy jungler sightings from official events and deaths", () => {
    const coach = new TacticalCoach();
    const sighting = coach.evaluate(makeSnapshot(), {
      catalog,
      newEvents: [{ EventName: "ChampionKill", EventTime: 600, KillerName: "EnemyJg#BR1", VictimName: "AllyTop#BR1", Assisters: [] }],
    });
    expect(sighting.state.jungler?.status).toBe("seen");
    expect(sighting.voiceAlerts.some(a => a.kind === "jungler" && a.text.includes("Lee Sin"))).toBe(true);

    const dragon = coach.evaluate(makeSnapshot({ gameTime: 630 }), {
      catalog,
      newEvents: [{ EventName: "DragonKill", EventTime: 630, KillerName: "EnemyJg#BR1" }],
    });
    expect(dragon.state.jungler?.location).toBe("no dragão");

    const dead = coach.evaluate(makeSnapshot({ gameTime: 660 }), {
      catalog,
      newEvents: [{ EventName: "ChampionKill", EventTime: 660, KillerName: "Me#BR1", VictimName: "EnemyJg#BR1" }],
    });
    expect(dead.state.jungler?.status).toBe("dead");
    expect(dead.voiceAlerts.some(a => a.text.includes("morreu"))).toBe(true);
  });

  it("validates coach.advancedTactics setting as boolean", () => {
    expect(() => configService.validateSetting("coach.advancedTactics", true)).not.toThrow();
    expect(() => configService.validateSetting("coach.advancedTactics", false)).not.toThrow();
    expect(() => configService.validateSetting("coach.advancedTactics", "sim")).toThrow();
  });

  it("loads player build history from local jsonl logs by champion and role", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "naafai-builds-"));
    try {
      const frame = {
        sessionId: "sess-1",
        gameData: { gameMode: "CLASSIC" },
        activePlayer: { riotId: "Me#BR1" },
        allPlayers: [
          {
            riotId: "Me#BR1",
            championName: "Jinx",
            position: "BOTTOM",
            items: [
              { itemID: 3031, displayName: "Infinity Edge" },
              { itemID: 3036, displayName: "Lord Dominik's Regards" },
            ],
          },
        ],
        events: { Events: [{ EventName: "GameEnd", Result: "Win" }] },
      };
      writeFileSync(path.join(dir, "2026-01-01.jsonl"), JSON.stringify(frame) + "\n", "utf8");
      const summary = await loadBuildHistory(dir, "Jinx", "BOTTOM", catalog);
      expect(summary.scope).toBe("role");
      expect(summary.games).toBe(1);
      expect(summary.items.map(i => i.id)).toEqual([3031, 3036]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("renders tactical board inside CurrentMatch when tactics are present", () => {
    const coach = new TacticalCoach();
    const { state } = coach.evaluate(makeSnapshot(), {
      catalog,
      history: { scope: "role", games: 3, items: [{ id: 3036, name: "Lembranças do Lorde Dominik", games: 3, wins: 2 }] },
    });
    const markup = renderToStaticMarkup(
      <MatchPanel
        match={{
          phase: "live",
          stats: { champion: "Jinx", gameTime: 600, kda: "4/0/2", gold: 1200, level: 9, cs: 100, csPerMinute: 10 },
        }}
        tactics={state}
        status="coaching"
        ttsStatus="idle"
        config={null}
        onNavigate={() => {}}
        onStart={() => {}}
      />,
    );
    expect(markup).toContain("Força e ouro");
    expect(markup).toContain("Mais forte");
    expect(markup).toContain("Jungler inimigo");
    expect(markup).toContain("Sugestão para a base");
    expect(markup).toContain("Chamado do Carrasco");
    expect(markup).toContain("Lembranças do Lorde Dominik");
  });
});
