import { EventEmitter } from "events";
import type { BrowserWindow } from "electron";
import { IPC } from "../../shared/channels";
import type { EngineState, EngineStatus, EngineEvent, LogEntry } from "../../shared/types";
import { populateEnvFromConfig } from "../lib/settings-bridge";
import * as configService from "./config-service";
import { CATEGORY_PRIORITIES, COOLDOWN_GROUPS } from "../../core/constants";
import type {
  AnalyzeSnapshotResult,
  CoachDecision,
  CoreLogger,
  CoreSettings,
  GameSnapshot,
  LoopStateShape,
  MatchupTip,
  SpeakResult,
  StrategicContext,
} from "../../core/types";
import { sortTriggersByUrgency } from "../../core/analyzer";

const OPENING_MATCHUP_TARGET_SECONDS = 50;
const OPENING_MATCHUP_MAX_SECONDS = 120;

type LoadedCore = {
  analyzeSnapshot: (snapshot: GameSnapshot, state: LoopStateShape) => Promise<AnalyzeSnapshotResult>;
  decideCoaching: (snapshot: GameSnapshot, triggers: string[], ctx: StrategicContext, mode: "live") => Promise<CoachDecision>;
  detectCategory: (priority: string | null) => string;
  getCategoryCooldown: (category: string) => number;
  getMatchupTip: (snapshot: GameSnapshot, mode: "live") => Promise<MatchupTip | null>;
  getSnapshot: (logGame?: CoreLogger["logGame"]) => Promise<GameSnapshot | null>;
  speak: (text: string) => Promise<SpeakResult>;
  createLogger: (mode?: string) => Promise<CoreLogger>;
  pickModePhrase: (key: string, mode?: string) => string;
  LoopState: new () => LoopStateShape;
  settings: CoreSettings;
};

let core: LoadedCore | null = null;

export class Engine extends EventEmitter {
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private mainWindow: BrowserWindow | null = null;
  private state: LoopStateShape | null = null;
  private logger: CoreLogger | null = null;

  public engineState: EngineState = {
    status: "idle",
    gameDetected: false,
    gameTime: 0,
    activeChampion: "",
    lastMessage: "",
    lastMessageSource: "",
    lastLLMMs: 0,
    lastTTSMs: 0,
    ttsStatus: "idle",
    llmStatus: "disabled",
    piperStatus: "missing",
    errorMessage: null,
  };

  setWindow(win: BrowserWindow) { this.mainWindow = win; }

  private send(event: EngineEvent) {
    this.emit("event", event);
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(IPC.ENGINE_EVENT, event);
    }
  }

  private log(entry: Partial<LogEntry> & { type: string }) {
    const full = { ts: new Date().toISOString(), sessionId: "", ...entry };
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(IPC.LOGS_ENTRY, full);
    }
  }

  private setStatus(status: EngineStatus) {
    this.engineState.status = status;
    this.send({ type: "status_change", status });
  }

  private applyConfigToRuntime() {
    const cfg = configService.getAll();
    const llmEnabled = cfg.llm.activeProvider !== "none";
    const llm = cfg.llm.activeProvider === "none" ? null : cfg.llm.providers[cfg.llm.activeProvider];

    populateEnvFromConfig();

    this.engineState.llmStatus = llmEnabled
      ? this.engineState.llmStatus === "calling"
        ? "calling"
        : "idle"
      : "disabled";
    this.engineState.piperStatus = cfg.tts.providers.piper.modelPath ? "installed" : "missing";

    if (!core) return;

    const s = core.settings;
    Object.assign(s, {
      zaiApiKey: llm?.apiKey ?? "",
      zaiEndpoint: llm?.endpoint ?? "",
      zaiModel: llm?.model ?? "",
      liveClientBaseUrl: "https://127.0.0.1:2999",
      pollIntervalSeconds: cfg.game.pollIntervalSeconds,
      coachingIntervalSeconds: cfg.game.coachingIntervalSeconds,
      mapReminderIntervalSeconds: cfg.game.mapReminderIntervalSeconds,
      stalledGoldThreshold: cfg.game.stalledGoldThreshold,
      dragonFirstSpawnSeconds: cfg.objectives.dragonFirstSpawn,
      dragonRespawnSeconds: cfg.objectives.dragonRespawn,
      grubsFirstSpawnSeconds: cfg.objectives.grubsFirstSpawn,
      grubsDespawnSeconds: cfg.objectives.grubsDespawn,
      heraldFirstSpawnSeconds: cfg.objectives.heraldFirstSpawn,
      heraldDespawnSeconds: cfg.objectives.heraldDespawn,
      baronFirstSpawnSeconds: cfg.objectives.baronFirstSpawn,
      baronRespawnSeconds: cfg.objectives.baronRespawn,
      objectiveOneMinuteCallSeconds: cfg.objectives.oneMinuteCall,
      objectiveThirtySecondsCallSeconds: cfg.objectives.thirtySecondsCall,
      objectiveTenSecondsCallSeconds: cfg.objectives.tenSecondsCall,
      ttsEnabled: true,
      ttsProvider:
        cfg.tts.activeProvider === "piper"
          ? "piper"
          : cfg.tts.activeProvider === "elevenlabs"
            ? "elevenlabs"
            : "say",
      ttsVolume: cfg.tts.volume,
      ttsVoice: cfg.tts.providers.system.voice,
      piperExecutable: cfg.tts.providers.piper.executablePath,
      piperModelPath: cfg.tts.providers.piper.modelPath,
      piperSpeaker: cfg.tts.providers.piper.speaker,
      elevenlabsApiKey: cfg.tts.providers.elevenlabs.apiKey,
      elevenlabsVoiceId: cfg.tts.providers.elevenlabs.voiceId,
      coachMessageMode: cfg.coach.messageMode,
      logsDir: cfg.logging.logsDir,
      logSnapshots: cfg.logging.logSnapshots,
      logLlmPayloads: cfg.logging.logLlmPayloads,
    });
  }

  public syncConfig() {
    this.applyConfigToRuntime();
    this.send({ type: "status_change", status: this.engineState.status });
  }

  private requireRuntime(): { core: LoadedCore; state: LoopStateShape; logger: CoreLogger } {
    if (!core || !this.state || !this.logger) {
      throw new Error("Engine runtime not initialized");
    }

    return { core, state: this.state, logger: this.logger };
  }

  private async loadCore() {
    if (core) return;
    this.applyConfigToRuntime();

    const [analyzerMod, coachMod, gameMod, voiceMod, loggerMod, stateMod, configMod, constantsMod] =
      await Promise.all([
        import("../../core/analyzer"),
        import("../../core/coach"),
        import("../../core/game"),
        import("../../core/voice"),
        import("../../core/logger"),
        import("../../core/state"),
        import("../../core/config"),
        import("../../core/constants"),
      ]);

    console.log("[Engine] Core loaded. logsDir:", configMod.settings.logsDir, "piperExe:", configMod.settings.piperExecutable, "model:", configMod.settings.piperModelPath);

    core = {
      analyzeSnapshot: analyzerMod.analyzeSnapshot,
      decideCoaching: coachMod.decideCoaching,
      detectCategory: coachMod.detectCategory,
      getCategoryCooldown: coachMod.getCategoryCooldown,
      getMatchupTip: coachMod.getMatchupTip,
      getSnapshot: gameMod.getSnapshot,
      speak: voiceMod.speak,
      createLogger: loggerMod.createLogger,
      pickModePhrase: constantsMod.pickModePhrase,
      LoopState: stateMod.LoopState,
      settings: configMod.settings,
    };

    this.applyConfigToRuntime();
  }

  async start() {
    if (this.running) return;
    this.running = true;
    console.log("[Engine] Starting...");

    try {
      await this.loadCore();
      const c = core;
      if (!c) throw new Error("Core failed to load");

      this.state = new c.LoopState();
      this.logger = await c.createLogger();

      this.engineState.piperStatus = c.settings.piperModelPath ? "installed" : "missing";
      this.setStatus("waiting_for_game");

      await this.logger.log("coach_ready", { message: "Coach iniciado via Electron" });
      this.log({ type: "coach_ready", message: "Coach iniciado" });
      console.log("[Engine] Started. Polling every", c.settings.pollIntervalSeconds, "s");

      const pollMs = c.settings.pollIntervalSeconds * 1000;
      this.intervalId = setInterval(() => this.safeTick(), pollMs);
    } catch (err) {
      console.error("[Engine] Start failed:", (err as Error).message, (err as Error).stack);
      this.setStatus("error");
      this.engineState.errorMessage = (err as Error).message;
      this.send({ type: "error", message: (err as Error).message });
      this.running = false;
    }
  }

  private async safeTick() {
    if (!core || !this.state || !this.logger) return;
    if ((this as { _ticking?: boolean })._ticking) return;
    (this as { _ticking?: boolean })._ticking = true;
    try {
      await this.tick();
    } catch (err) {
      console.error("[Engine] Tick error:", (err as Error).message);
      this.log({ type: "engine_error", message: (err as Error).message });
    } finally {
      (this as { _ticking?: boolean })._ticking = false;
    }
  }

  private async tick() {
    const { core: c, state: st, logger: lg } = this.requireRuntime();

    const snapshot = await c.getSnapshot(c.settings.logSnapshots ? (type, payload) => lg.logGame(type, payload) : undefined);

    // No game running
    if (!snapshot) {
      if (!st.hasLoggedWaitingState) {
        if (st.lastGameTime !== null) {
          await lg.log("game_ended", { lastGameTime: st.lastGameTime });
          st.reset();
          this.engineState.gameDetected = false;
          this.engineState.gameTime = 0;
          this.engineState.activeChampion = "";
          this.send({ type: "game_ended" });
        }
        await lg.log("waiting_for_game");
        st.hasLoggedWaitingState = true;
        this.log({ type: "waiting_for_game" });
      }
      this.setStatus("waiting_for_game");
      return;
    }

    // Game detected for first time
    if (st.hasLoggedWaitingState) {
      await lg.newSession();
      await lg.log("game_detected", {
        gameTime: snapshot.gameTime,
        activePlayer: snapshot.activePlayerName,
        champion: snapshot.activePlayerChampion,
      });
      st.hasLoggedWaitingState = false;
      this.send({ type: "game_detected", champion: snapshot.activePlayerChampion, gameTime: snapshot.gameTime });
      this.log({ type: "game_detected", gameTime: snapshot.gameTime, message: `Partida detectada: ${snapshot.activePlayerChampion}` });
      console.log("[Engine] Game detected:", snapshot.activePlayerChampion);
    }

    const gameTime = snapshot.gameTime;
    this.engineState.gameDetected = true;
    this.engineState.gameTime = gameTime;
    this.engineState.activeChampion = snapshot.activePlayerChampion;
    this.setStatus("coaching");

    // Game reset
    if (st.detectGameReset(gameTime)) {
      st.reset();
      await lg.newSession();
      await lg.log("game_reset", { newGameTime: gameTime });
      console.log("[Engine] Game reset detected");
    }
    st.lastGameTime = gameTime;

    // Capture sessions independently of voice. Recheck the switch after asynchronous work.
    const allowed = () => this.running && configService.alertsEnabled();
    if (!allowed()) {
      st.drainPendingTriggers();
      return;
    }
    const llmEnabled = configService.getConfigStore().get("llm").activeProvider !== "none";
    if (!st.openingGreetingDone && gameTime < OPENING_MATCHUP_MAX_SECONDS) {
      st.openingGreetingDone = true;
      try {
        const greeting = c.pickModePhrase("inicioPartida");
        const tts = await c.speak(greeting);
        this.updateLastMessage(greeting, "heuristic", 0, tts.generateMs ?? 0);
        this.log({ type: "coach_speak", gameTime, message: greeting });
      } catch (err) {
        console.error("[Engine] Opening greeting error:", (err as Error).message);
      }
    }

    if (allowed() && !st.matchupDone && llmEnabled && gameTime >= OPENING_MATCHUP_TARGET_SECONDS && gameTime < OPENING_MATCHUP_MAX_SECONDS) {
      st.matchupDone = true;
      try {
        const matchup = await c.getMatchupTip(snapshot, "live");
        if (matchup && allowed()) {
          const tts = await c.speak(matchup.message);
          this.updateLastMessage(matchup.message, "heuristic", matchup.llmMs, tts.generateMs ?? 0);
          this.log({ type: "coach_speak", gameTime, message: matchup.message });
          await lg.log("matchup_tip", { gameTime, message: matchup.message, llmMs: matchup.llmMs, llmTokens: matchup.llmTokens });
          st.lastCoachingAt = gameTime;
          console.log(`[Engine] Matchup tip: "${matchup.message}" (${matchup.llmMs}ms)`);
        } else {
          await lg.log("matchup_skip", { gameTime, reason: "getMatchupTip returned null" });
        }
      } catch (err) {
        console.error("[Engine] Matchup error:", (err as Error).message);
        await lg.log("matchup_error", { gameTime, error: (err as Error).message });
      }
    }

    // Analyze
    const { triggers: newTriggers, strategicContext } = await c.analyzeSnapshot(snapshot, st);
    const pending = st.drainPendingTriggers();
    const triggers = sortTriggersByUrgency([...new Set([...pending, ...newTriggers])]);
    const dueForCoaching = gameTime - (st.lastCoachingAt || 0) >= c.settings.coachingIntervalSeconds;

    // Log snapshot to system log
    if (c.settings.logSnapshots) {
      await lg.log("snapshot", {
        gameTime,
        champion: snapshot.activePlayerChampion,
        gold: snapshot.activePlayerGold,
        kda: snapshot.activePlayerKda,
        triggers,
        strategicContext,
      });
    }

    if (!dueForCoaching && triggers.length === 0) {
      await lg.log("loop_skip", { gameTime, reason: "sem gatilho e fora do intervalo" });
      return;
    }

    // Coach decision
    let decision: CoachDecision;
    try {
      if (!allowed()) return;
      decision = await c.decideCoaching(snapshot, triggers, strategicContext, "live");
      this.engineState.llmStatus = llmEnabled ? "idle" : "disabled";
    } catch (err) {
      this.engineState.llmStatus = llmEnabled ? "error" : "disabled";
      this.log({ type: "coach_error", gameTime, message: (err as Error).message });
      console.error("[Engine] Coach error:", (err as Error).message);
      return;
    }

    if (decision.priority && triggers.length > 1) {
      st.queueTriggers(triggers.filter((t) => t !== decision.priority));
    }

    await lg.log("coach_decision", {
      gameTime, triggers, priority: decision.priority,
      shouldSpeak: decision.shouldSpeak, reason: decision.reason,
      fallbackUsed: decision.fallbackUsed, skippedLlm: decision.skippedLlm,
      llmMs: decision.llmMs, llmError: decision.llmError,
      llmTokens: decision.llmTokens,
    });
    this.log({ type: "coach_decision", gameTime, priority: decision.priority ?? "", shouldSpeak: decision.shouldSpeak });

    if (!decision.skippedLlm) {
      if (c.settings.logLlmPayloads) {
        await lg.log("llm_payload", {
          gameTime,
          prompt: decision.prompt,
          rawModelMessage: decision.rawModelMessage,
          llmMs: decision.llmMs,
          llmError: decision.llmError,
          llmTokens: decision.llmTokens,
        });
      }

      if (decision.llmError) {
        this.send({ type: "llm_error", gameTime, error: decision.llmError, llmMs: decision.llmMs });
      } else {
        this.send({
          type: "llm_response",
          gameTime,
          llmMs: decision.llmMs,
          fallbackUsed: decision.fallbackUsed,
          rawModelMessage: decision.rawModelMessage,
        });
      }
    }

    if (decision.shouldSpeak && allowed()) {
      const category = c.detectCategory(decision.priority);

      // Check user toggle
      const msgCfg = configService.getConfigStore().get("messages")[category];
      if (msgCfg && !msgCfg.enabled) {
        this.log({ type: "msg_skipped", gameTime, message: `Categoria "${category}" desabilitada` });
        return;
      }

      // Category cooldown
      const cooldown = msgCfg?.cooldownSeconds ?? c.getCategoryCooldown(category);
      if (!st.canRepeatMessage(category, gameTime, cooldown)) {
        st.queueTriggers(triggers.filter((t) => c.detectCategory(t) !== category));
        return;
      }

      // Group cooldown (e.g. inimigoPerigo group)
      if (!st.canRepeatGroup(category, gameTime)) {
        this.log({ type: "msg_skipped", gameTime, message: `Grupo de "${category}" em cooldown` });
        return;
      }

      // Suppress map reminders if any message was spoken within 15s
      if (category === "mapa" && gameTime - st.lastSpeakGameTime < 15) {
        this.log({ type: "msg_skipped", gameTime, message: `Mapa suprimido: mensagem recente há ${Math.round(gameTime - st.lastSpeakGameTime)}s` });
        return;
      }

      // Global rate limiter (12s minimum between speaks)
      if (!st.canSpeakGlobal(gameTime)) {
        const prio = CATEGORY_PRIORITIES[category] ?? 0;
        if (prio >= 2 && decision.priority) {
          st.queueTriggers([decision.priority]);
        }
        this.log({ type: "msg_rate_limited", gameTime, message: `Rate limited: "${category}" (prio ${prio})` });
        return;
      }

      st.markMessageSpoken(category, gameTime);
      st.markGlobalSpeak(gameTime);

      // Mark group cooldown if applicable
      const groupName = COOLDOWN_GROUPS[category];
      if (groupName) {
        st.markGroupSpoken(groupName, gameTime);
      }

      if (!allowed()) return;
      this.send({ type: "tts_start", message: decision.message });
      this.engineState.ttsStatus = "speaking";
      try {
        const tts = await c.speak(decision.message);
        const source = decision.skippedLlm ? "heuristic" : decision.fallbackUsed ? "fallback" : "llm";
        this.updateLastMessage(decision.message, source, decision.llmMs ?? 0, tts.generateMs ?? 0);
        this.engineState.ttsStatus = "idle";
        this.send({ type: "tts_done", provider: tts.provider ?? "unknown", generateMs: tts.generateMs ?? 0 });
        await lg.log("coach_speak", { gameTime, message: decision.message, source });
        await lg.log("tts_success", { gameTime, provider: tts.provider, message: decision.message, ttsGenerateMs: tts.generateMs ?? 0, llmMs: decision.llmMs });
        this.log({ type: "coach_speak", gameTime, message: decision.message, source });
        console.log(`[Engine] [${Math.floor(gameTime / 60)}:${String(Math.floor(gameTime % 60)).padStart(2, "0")}] ${decision.message} [${source}]`);
      } catch (err) {
        this.engineState.ttsStatus = "error";
        await lg.log("tts_error", { gameTime, error: (err as Error).message });
        this.send({ type: "tts_error", error: (err as Error).message });
        console.error("[Engine] TTS error:", (err as Error).message);
      }
    } else {
      await lg.log("coach_silence", { gameTime, reason: decision.reason });
      this.log({ type: "coach_silence", gameTime, reason: decision.reason });
    }

    st.lastCoachingAt = gameTime;
  }

  private updateLastMessage(message: string, source: "llm" | "heuristic" | "fallback", llmMs: number, ttsMs: number) {
    this.engineState.lastMessage = message;
    this.engineState.lastMessageSource = source;
    this.engineState.lastLLMMs = llmMs;
    this.engineState.lastTTSMs = ttsMs;
    this.send({ type: "coaching", message, source, llmMs, ttsMs });
  }

  stop() {
    if (this.intervalId) { clearInterval(this.intervalId); this.intervalId = null; }
    this.running = false;
    (this as { _ticking?: boolean })._ticking = false;
    this.setStatus("idle");
    this.engineState.gameDetected = false;
    console.log("[Engine] Stopped");
  }
}

export const engine = new Engine();
