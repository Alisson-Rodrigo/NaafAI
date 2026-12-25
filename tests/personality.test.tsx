import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { GameSnapshot } from "../src/core/types";
import type { FerroConfig } from "../src/shared/types";
import { commentInterval, commentLimit, frequencies, personality } from "../src/shared/personality";
import { LivePersonality, observations, paceComment, repetitionKey } from "../src/core/extra/personality";
import { LiveCommentary } from "../src/main/services/live-commentary";
import * as configService from "../src/main/services/config-service";
import PersonalityPanel from "../src/renderer/components/settings/PersonalityPanel";
import { MatchPanel } from "../src/renderer/pages/CurrentMatch";

function snapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    gameTime: 480,
    activePlayerName: "JogadorOculto#BR1",
    activePlayerChampion: "Jinx",
    activePlayerLevel: 7,
    activePlayerIsDead: false,
    activePlayerRespawnTimer: 0,
    activePlayerGold: 1600,
    activePlayerTeam: "ORDER",
    activePlayerKda: "2/0/1",
    activePlayerPosition: "BOTTOM",
    activePlayerCs: 56,
    alliedPlayers: [],
    enemyPlayers: [],
    events: [],
    ...overrides,
  };
}

function baseConfig(overrides: Partial<FerroConfig> = {}): FerroConfig {
  return {
    goals: {},
    riot: { apiKey: "", platform: "br1" },
    llm: {
      activeProvider: "none",
      providers: {
        zai: { apiKey: "", endpoint: "", model: "glm-5" },
        openai: { apiKey: "", endpoint: "", model: "gpt-4o-mini" },
        gemini: { apiKey: "", endpoint: "", model: "gemini-2.0-flash" },
      },
    },
    tts: {
      activeProvider: "piper",
      volume: 0.8,
      providers: {
        piper: { executablePath: "", modelPath: "", speaker: -1 },
        elevenlabs: { apiKey: "", voiceId: "" },
        system: { voice: "Microsoft Maria Desktop" },
      },
    },
    coach: {
      ...personality({}),
      messageMode: "serio",
      tacticalAlerts: false,
    },
    game: {
      pollIntervalSeconds: 5,
      coachingIntervalSeconds: 20,
      mapReminderIntervalSeconds: 45,
      stalledGoldThreshold: 1500,
    },
    objectives: {
      dragonFirstSpawn: 300,
      dragonRespawn: 300,
      grubsFirstSpawn: 480,
      grubsDespawn: 885,
      heraldFirstSpawn: 900,
      heraldDespawn: 1185,
      baronFirstSpawn: 1200,
      baronRespawn: 360,
      oneMinuteCall: 70,
      thirtySecondsCall: 35,
      tenSecondsCall: 12,
    },
    messages: {
      generico: { enabled: true, cooldownSeconds: 30 },
    },
    logging: { logsDir: "", logSnapshots: true, logLlmPayloads: false },
    app: { onboardingCompleted: true, windowBounds: null },
    ...overrides,
  };
}

describe("personality defaults and helpers", () => {
  it("normalizes unknown personality fields to safe defaults", () => {
    expect(personality({})).toEqual({
      style: "tryhard",
      frequency: "balanced",
      gossip: false,
      muted: false,
    });
    expect(personality({ style: "fun", frequency: "frequent", gossip: true, muted: true })).toEqual({
      style: "fun",
      frequency: "frequent",
      gossip: true,
      muted: true,
    });
    expect(personality({ style: "invalido" as never, frequency: "extrema" as never })).toEqual({
      style: "tryhard",
      frequency: "balanced",
      gossip: false,
      muted: false,
    });
  });

  it("separates repetition keys for scoreboard events, objective timers, and captures", () => {
    expect(repetitionKey("ace inimigo", "generico")).toBe("placar:ace");
    expect(repetitionKey("first blood aliado", "generico")).toBe("placar:firstBlood");
    expect(repetitionKey("dragão em 1 minuto", "objetivo")).toBe("previsão:dragão");
    expect(repetitionKey("DragonKill", "objetivo")).toBe("captura:DragonKill");
    expect(repetitionKey("lembrete de mapa", "mapa")).toBe("mapa");
  });

  it("evaluates farm pace against role goals and ignores early or zero CS snapshots", () => {
    expect(paceComment(snapshot({ gameTime: 120, activePlayerCs: 20 }), {})).toBe("");
    expect(paceComment(snapshot({ gameTime: 300, activePlayerCs: 0 }), {})).toBe("");
    expect(paceComment(snapshot({ gameTime: 600, activePlayerCs: 70 }), {})).toContain("Meta de tropas em dia!");
    expect(paceComment(snapshot({ gameTime: 600, activePlayerCs: 50 }), { BOTTOM: { maxDeaths: 4, minCsPerMin: 8 } }))
      .toContain("Sua meta é 8 por minuto.");
  });

  it("builds factual observations without leaking player names", () => {
    const lines = observations(
      snapshot({ activePlayerKda: "2/0/4", activePlayerCs: 80, csOneMinuteAgo: 72, gameTime: 600 }),
      personality({ style: "fun" }),
      {},
    );
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(lines.some(line => line.includes("JogadorOculto"))).toBe(false);
    expect(lines.some(line => line.includes("assistências"))).toBe(true);
    expect(lines.some(line => line.includes("8 tropas no último minuto"))).toBe(true);
  });
});

describe("LivePersonality reactions and variety", () => {
  it("keeps Tryhard and For Fun openings consistent even when legacy messageMode is puto or meme", () => {
    const lp = new LivePersonality();
    const tryhard = lp.line("início", snapshot({ gameTime: 20 }), personality({ style: "tryhard" }), "puto", {});
    const fun = lp.line("início", snapshot({ gameTime: 20 }), personality({ style: "fun" }), "puto", {});
    expect(tryhard).toBe("Partida iniciada. Foco nos objetivos e no placar.");
    expect(fun).toBe("Partida na tela! Bora pra cima.");
  });

  it("keeps For Fun kill reactions free of profanity even if messageMode is puto", () => {
    const lp = new LivePersonality();
    const lines = [1, 2, 3, 4].map(() =>
      lp.line("abate pessoal", snapshot({ activePlayerKda: "4/1/0" }), personality({ style: "fun" }), "puto", {}),
    );
    expect(lines.every(line => !/porra|merda|caralho|puta/i.test(line))).toBe(true);
    expect(new Set(lines).size).toBeGreaterThan(1);
  });

  it("reacts to multi-kills, kill+assist, and 3-kill streaks without dying", () => {
    const lp = new LivePersonality();
    const fun = personality({ style: "fun" });

    lp.observe(snapshot({ activePlayerKda: "2/0/0" }), "0/0/0");
    expect(lp.line("abate pessoal", snapshot({ activePlayerKda: "2/0/0" }), fun, "serio", {})).toContain("2 abates nessa troca");

    lp.observe(snapshot({ activePlayerKda: "3/0/1" }), "2/0/0");
    expect(lp.line("abate pessoal", snapshot({ activePlayerKda: "3/0/1" }), fun, "serio", {})).toContain("Abate e assistência");

    lp.observe(snapshot({ activePlayerKda: "3/1/1" }), "3/0/1");
    lp.observe(snapshot({ activePlayerKda: "4/1/1" }), "3/1/1");
    lp.observe(snapshot({ activePlayerKda: "5/1/1" }), "4/1/1");
    lp.observe(snapshot({ activePlayerKda: "6/1/1" }), "5/1/1");
    expect(lp.line("abate pessoal", snapshot({ activePlayerKda: "6/1/1" }), fun, "serio", {})).toContain("3 abates seguidos sem morrer");
  });

  it("includes respawn countdown on death and respects gold mention cooldowns", () => {
    const lp = new LivePersonality();
    const fun = personality({ style: "fun" });
    const death = lp.line(
      "morte pessoal",
      snapshot({ activePlayerIsDead: true, activePlayerRespawnTimer: 18 }),
      fun,
      "serio",
      {},
    );
    expect(death).toContain("18 segundos");

    expect(lp.canMentionGold(snapshot({ activePlayerGold: 1500, gameTime: 300 }))).toBe(true);
    lp.line("ouro parado alto", snapshot({ activePlayerGold: 1500, gameTime: 300 }), fun, "serio", {});
    expect(lp.canMentionGold(snapshot({ activePlayerGold: 1600, gameTime: 320 }))).toBe(false);
    expect(lp.canMentionGold(snapshot({ activePlayerGold: 1800, gameTime: 320 }))).toBe(true);

    lp.observe(snapshot({ activePlayerGold: 200, gameTime: 330 }));
    expect(lp.canMentionGold(snapshot({ activePlayerGold: 200, gameTime: 335 }))).toBe(true);
  });

  it("guards Dicas e Fofoca behind For Fun, gossip switch, frequency, combat, speech, and mid-match startup", () => {
    const lp = new LivePersonality();
    const funGossip = personality({ style: "fun", frequency: "frequent", gossip: true });
    const tryhard = personality({ style: "tryhard", frequency: "frequent", gossip: true });

    // Entering mid-match should not fire gossip immediately on the first quiet reading.
    lp.observe(snapshot({ gameTime: 300 }));
    expect(lp.canChat(300, 0, tryhard)).toBe(false);
    expect(lp.canChat(300, 0, personality({ style: "fun", frequency: "frequent", gossip: false }))).toBe(false);
    expect(lp.canChat(300, 0, funGossip)).toBe(false);

    // After waiting the configured chatter interval, gossip becomes allowed when quiet.
    const readyAt = 300 + frequencies.frequent.chatter;
    expect(lp.canChat(readyAt, 0, funGossip)).toBe(true);
    expect(lp.canChat(readyAt, readyAt - 10, funGossip)).toBe(false);

    const firstAside = lp.line("conversa", snapshot({ gameTime: readyAt }), funGossip, "serio", {});
    expect(lp.canChat(readyAt + 20, 0, funGossip)).toBe(false);
    const secondAside = lp.line("conversa", snapshot({ gameTime: readyAt + 70 }), funGossip, "serio", {});
    expect(secondAside).not.toBe(firstAside);

    // Combat pauses gossip for at least 20 seconds.
    lp.observe(snapshot({ gameTime: readyAt + 80, activePlayerKda: "3/0/1" }), "2/0/1");
    expect(lp.canChat(readyAt + 95, 0, funGossip)).toBe(false);
    expect(lp.canChat(readyAt + 140, 0, funGossip)).toBe(true);
  });
});

describe("LiveCommentary index-only AI selection", () => {
  const provider = { apiKey: "fake", endpoint: "https://example.com", model: "test" };

  it("enforces interval, limit, cancellation, and fallback when reply is invalid", async () => {
    const select = vi.fn<NonNullable<ConstructorParameters<typeof LiveCommentary>[0]>>()
      .mockResolvedValueOnce("Opção B")
      .mockResolvedValueOnce(undefined)
      .mockResolvedValue("Opção C");
    const commentary = new LiveCommentary(select);

    expect(commentary.state.status).toBe("off");
    expect(commentary.due(100)).toBe(false);

    commentary.enable(true);
    expect(commentary.state.status).toBe("waiting");
    expect(commentary.due(100)).toBe(true);

    await commentary.request(100, ["Opção A", "Opção B"], provider);
    expect(commentary.state.status).toBe("ready");
    expect(commentary.state.requests).toBe(1);
    expect(commentary.take(110, ["Opção A", "Opção B"])).toMatchObject({
      message: "Opção B",
      fallback: false,
    });

    // Respects minimum interval between requests.
    expect(commentary.due(100 + commentInterval - 1)).toBe(false);
    expect(commentary.due(100 + commentInterval)).toBe(true);

    // Falls back to the first local option if the model returns no valid choice.
    await commentary.request(100 + commentInterval, ["Opção A", "Opção C"], provider);
    expect(commentary.state.status).toBe("fallback");
    expect(commentary.take(100 + commentInterval + 20, ["Opção A", "Opção C"])).toBeUndefined();

    // Stops at commentLimit per match when fresh options are available, and skips when fewer than 2 remain.
    for (let i = 2; i < commentLimit; i++) {
      const round = [`Fato ${i}A`, `Fato ${i}B`];
      await commentary.request(100 + i * commentInterval, round, provider);
      commentary.take(100 + i * commentInterval, round);
    }
    expect(commentary.state.requests).toBe(commentLimit);
    expect(commentary.due(100 + commentLimit * commentInterval)).toBe(false);

    commentary.enable(false);
    expect(commentary.state.status).toBe("off");

    commentary.enable(true);
    await commentary.request(2000, ["Opção única"], provider);
    expect(commentary.state.requests).toBe(commentLimit);
  });
});

describe("config-service personality validation", () => {
  it("accepts valid personality settings and rejects invalid values", () => {
    expect(() => configService.validateSetting("coach.style", "tryhard")).not.toThrow();
    expect(() => configService.validateSetting("coach.style", "fun")).not.toThrow();
    expect(() => configService.validateSetting("coach.frequency", "quiet")).not.toThrow();
    expect(() => configService.validateSetting("coach.frequency", "balanced")).not.toThrow();
    expect(() => configService.validateSetting("coach.frequency", "frequent")).not.toThrow();
    expect(() => configService.validateSetting("coach.gossip", true)).not.toThrow();
    expect(() => configService.validateSetting("coach.muted", true)).not.toThrow();

    expect(() => configService.validateSetting("coach.style", "caos")).toThrow();
    expect(() => configService.validateSetting("coach.frequency", "sempre")).toThrow();
    expect(() => configService.validateSetting("coach.gossip", "sim")).toThrow();
    expect(() => configService.validateSetting("coach.muted", 1)).toThrow();
  });
});

describe("Personality UI and MatchPanel indicators", () => {
  it("shows Dicas e Fofoca only in For Fun and keeps notices off text visible", () => {
    const tryhardMarkup = renderToStaticMarkup(<PersonalityPanel config={baseConfig()} />);
    expect(tryhardMarkup).toContain("Tryhard");
    expect(tryhardMarkup).toContain("For Fun");
    expect(tryhardMarkup).toContain("Avisos desligados");
    expect(tryhardMarkup).not.toContain("Dicas e Fofoca");
    expect(tryhardMarkup).not.toContain("créditos da ElevenLabs");

    const funConfig = baseConfig({
      coach: { style: "fun", frequency: "frequent", gossip: true, muted: true, messageMode: "serio", tacticalAlerts: true },
      tts: {
        activeProvider: "elevenlabs",
        volume: 0.8,
        providers: {
          piper: { executablePath: "", modelPath: "", speaker: -1 },
          elevenlabs: { apiKey: "", voiceId: "v1", hasApiKey: true },
          system: { voice: "Microsoft Maria Desktop" },
        },
      },
    });
    const funMarkup = renderToStaticMarkup(<PersonalityPanel config={funConfig} />);
    expect(funMarkup).toContain("Dicas e Fofoca");
    expect(funMarkup).toContain("Apenas texto");
    expect(funMarkup).toContain("créditos da ElevenLabs");
  });

  it("renders active personality summary, muted state, and match commentary opt-in in CurrentMatch", () => {
    const config = baseConfig({
      coach: { style: "fun", frequency: "frequent", gossip: true, muted: true, messageMode: "serio", tacticalAlerts: true },
      llm: {
        activeProvider: "openai",
        providers: {
          zai: { apiKey: "", endpoint: "", model: "glm-5" },
          openai: { apiKey: "", endpoint: "", model: "gpt-4o-mini", hasApiKey: true },
          gemini: { apiKey: "", endpoint: "", model: "gemini-2.0-flash" },
        },
      },
    });
    const markup = renderToStaticMarkup(
      <MatchPanel
        match={{
          phase: "live",
          stats: { champion: "Jinx", gameTime: 480, kda: "2/0/1", gold: 1600, level: 7, cs: 56, csPerMinute: 7 },
        }}
        commentary={{ enabled: false, requests: 0, status: "off" }}
        status="coaching"
        ttsStatus="idle"
        lastMessage="Mais um pra conta!"
        config={config}
        onNavigate={() => {}}
        onStart={() => {}}
      />,
    );
    expect(markup).toContain("For Fun · Frequente · Dicas e Fofoca");
    expect(markup).toContain("Apenas texto · Som desativado em Mensagens");
    expect(markup).toContain("Ativar IA nesta partida");
    expect(markup).toContain("Mais um pra conta!");
  });
});
