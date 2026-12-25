import { TacticalCoach } from "../../core/extra/tactical-coach";
import { getItemCatalog, type ItemCatalog } from "../../core/ddragon";
import { loadBuildHistory } from "./build-history";
import type { BuildHistorySummary } from "../../shared/tactics";
import path from "path";
import { LivePersonality, observations, repetitionKey } from "../../core/extra/personality";
import { LiveCommentary } from "./live-commentary";
import { frequencies, personality } from "../../shared/personality";
import { EventEmitter } from "events";
import type { BrowserWindow } from "electron";
import { IPC } from "../../shared/channels";
import type { EngineState, EngineStatus, EngineEvent, LogEntry } from "../../shared/types";
import { populateEnvFromConfig } from "../lib/settings-bridge";
import * as configService from "./config-service";
import { describeLive, FarmPace, isObjectiveKill, isObjectiveTimer, liveCategory, personalEvents } from "../../core/live-alerts";
import { COOLDOWN_GROUPS } from "../../core/constants";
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
    alertsEnabled: false,
    currentMatch: { phase: "waiting" },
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
    this.engineState.alertsEnabled = cfg.coach.tacticalAlerts === true;
    if (cfg.coach.advancedTactics !== true) this.engineState.tactics = undefined;
    this.engineState.voiceMuted = cfg.tts.volume === 0 || cfg.coach.muted === true;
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
      ttsSpeed: cfg.tts.speed ?? 1,
      ttsPitch: cfg.tts.pitch ?? 0,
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

  public syncConfig(path?: string) {
    if (this.commentary.state.enabled) {
      if (!path || path.startsWith("llm.") || path === "coach.tacticalAlerts" || path === "messages") this.commentary.enable(false);
      else this.commentary.cancel();
    }
    if (!configService.alertsEnabled()) this.deferred.clear();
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
    this.applyConfigToRuntime();
    if (core) return;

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

      this.clearMatch();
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

  private personality = new LivePersonality();
  private commentary = new LiveCommentary();
  private tacticalCoach = new TacticalCoach();
  private itemCatalog?: ItemCatalog;
  private itemCatalogPromise?: Promise<ItemCatalog>;
  private buildHistoryKey = "";
  private buildHistory: BuildHistorySummary = { scope: "none", games: 0, items: [] };
  private buildHistoryPromise?: Promise<void>;

  private ensureTacticalData(champion: string, role: string, logsDir: string) {
    if (!this.itemCatalog && !this.itemCatalogPromise) {
      this.itemCatalogPromise = getItemCatalog()
        .then(catalog => { this.itemCatalog = catalog; return catalog; })
        .catch(() => {
          this.itemCatalogPromise = undefined;
          return new Map();
        });
    }
    const key = `${logsDir}|${champion}|${role}`;
    if (champion && key !== this.buildHistoryKey && !this.buildHistoryPromise) {
      this.buildHistoryKey = key;
      const gameDir = path.join(logsDir, "game");
      this.buildHistoryPromise = loadBuildHistory(gameDir, champion, role, this.itemCatalog)
        .then(summary => { if (this.buildHistoryKey === key) this.buildHistory = summary; })
        .catch(() => {})
        .finally(() => { this.buildHistoryPromise = undefined; });
    }
  }

  setMatchCommentary(enabled: boolean): boolean {
    if (enabled) {
      if (!this.running || this.engineState.currentMatch?.phase !== "live" || !configService.alertsEnabled()) return false;
      const { llm, messages } = configService.getAll();
      if (llm.activeProvider === "none" || !llm.providers[llm.activeProvider].apiKey || !messages.generico.enabled) return false;
    }
    this.commentary.enable(enabled);
    this.engineState.commentary = this.commentary.state;
    this.send({ type: "status_change", status: this.engineState.status });
    return true;
  }

  private pace = new FarmPace();
  private wasDead = false;
  private deferred = new Map<string, number>();
  private misses = 0;
  private sessionRecorded = false;
  private localRiotId?: string;
  private review?: { sessionId?: string; riotId?: string; abort: AbortController };

  get finishedMatch() { return this.review; }

  private clearMatch() {
    this.personality = new LivePersonality();
    this.tacticalCoach = new TacticalCoach();
    this.buildHistoryKey = "";
    this.buildHistory = { scope: "none", games: 0, items: [] };
    this.engineState.tactics = undefined;
    this.commentary.enable(false);
    this.commentary = new LiveCommentary();
    this.engineState.commentary = this.commentary.state;
    this.deferred.clear();
    this.wasDead = false;
    this.pace = new FarmPace();
    this.review?.abort.abort();
    this.review = undefined;
    this.localRiotId = undefined;
    this.misses = 0;
    this.sessionRecorded = false;
    Object.assign(this.engineState, {
      currentMatch: { phase: "waiting" }, gameDetected: false, gameTime: 0, activeChampion: "",
      ttsStatus: "idle", lastMessage: "", lastMessageSource: "", lastLLMMs: 0, lastTTSMs: 0,
    });
  }

  private async finishMatch(st: LoopStateShape, lg: CoreLogger) {
    const { lastGameTime } = st;
    const review = {
      sessionId: this.sessionRecorded ? lg.sessionId : undefined,
      riotId: this.localRiotId,
      abort: new AbortController(),
    };
    st.reset();
    st.hasLoggedWaitingState = true;
    this.clearMatch();
    this.review = review;
    this.engineState.currentMatch = {
      phase: "ended", recorded: !!review.sessionId, hasRiotId: !!review.riotId,
    };
    this.setStatus("waiting_for_game");
    this.send({ type: "game_ended" });
    await lg.log("game_ended", { lastGameTime });
  }

  private async tick() {
    const { core: c, state: st, logger: lg } = this.requireRuntime();
    // Delay the write until we know which session owns this first or reset frame.
    const frames: Parameters<CoreLogger["logGame"]>[] = [];
    const snapshot = await c.getSnapshot(c.settings.logSnapshots
      ? async (...frame) => { frames.push(frame); } : undefined);
    if (!this.running || this.state !== st) return;

    if (!snapshot) {
      this.commentary.cancel();
      const match = this.engineState.currentMatch;
      if (match && (match.phase === "live" || match.phase === "interrupted")) {
        if (++this.misses >= 3) {
          await this.finishMatch(st, lg);
        } else {
          this.engineState.currentMatch = { phase: "interrupted", stats: match.stats };
          this.setStatus("paused");
        }
      } else if (!st.hasLoggedWaitingState) {
        st.hasLoggedWaitingState = true;
        await lg.log("waiting_for_game");
        this.log({ type: "waiting_for_game" });
      }
      return;
    }

    const gameTime = snapshot.gameTime;
    const ended = snapshot.events?.some(event => event.EventName === "GameEnd");
    // The endpoint can keep returning the final frame until the game client exits.
    if (ended && this.review) return;
    const reset = st.detectGameReset(gameTime);
    const first = st.lastGameTime === null || reset;
    if (first) {
      this.clearMatch();
      if (reset) st.reset();
      await lg.newSession();
      st.hasLoggedWaitingState = false;
      await lg.log("game_detected", { gameTime, champion: snapshot.activePlayerChampion });
      this.log({ type: "game_detected", gameTime, message: `Partida detectada: ${snapshot.activePlayerChampion}` });
    }

    this.misses = 0;
    st.lastGameTime = gameTime;
    this.localRiotId ??= snapshot.activeRiotId;
    for (const frame of frames) {
      try {
        await lg.logGame(...frame);
        this.sessionRecorded = true;
      } catch {
        this.log({ type: "engine_error", message: "Falha ao salvar o registro local." });
      }
    }
    if (!this.running || this.state !== st) return;
    if (ended) {
      const result = snapshot.events.find(e => e.EventName === "GameEnd")?.Result;
      await this.finishMatch(st, lg);
      if ((result === "Win" || result === "Lose") && this.state === st && configService.alertsEnabled() &&
          configService.getConfigStore().get("messages").generico?.enabled !== false) {
        const coach = configService.getConfigStore().get("coach");
        const text = this.personality.line(result === "Win" ? "vitória" : "derrota", snapshot, personality(coach), coach.messageMode, {});
        const review = this.review;
        const finish = () => {
          if (this.running && this.review === review && configService.alertsEnabled() &&
              configService.getConfigStore().get("messages").generico?.enabled !== false) this.announce(text, gameTime);
        };
        if (this.playback) void this.playback.then(finish);
        else finish();
      }
      return;
    }

    const respawned = this.wasDead && !snapshot.activePlayerIsDead;
    this.wasDead = snapshot.activePlayerIsDead;
    const prior = this.engineState.currentMatch;
    const previousKda = prior && "stats" in prior ? prior.stats.kda : undefined;
    const cs = snapshot.activePlayerCs ?? 0;
    snapshot.csOneMinuteAgo = this.pace.read(gameTime, cs);
    this.engineState.currentMatch = {
      phase: "live",
      stats: {
        champion: snapshot.activePlayerChampion, gameTime, kda: snapshot.activePlayerKda,
        gold: Math.floor(snapshot.activePlayerGold), level: snapshot.activePlayerLevel,
        cs, csPerMinute: gameTime > 0 ? cs * 60 / gameTime : 0,
      },
    };
    this.engineState.gameDetected = true;
    this.engineState.gameTime = gameTime;
    this.engineState.activeChampion = snapshot.activePlayerChampion;
    this.setStatus("coaching");
    if (first) this.send({ type: "game_detected", champion: snapshot.activePlayerChampion, gameTime });

    const advanced = configService.advancedTacticsEnabled();
    const events = snapshot.events ?? [];
    if (st.lastAnalyzedGameTime === null) {
      const recent = events.findIndex(e => Number(e.EventTime) >= gameTime - 10);
      st.lastSeenEventCount = recent < 0 ? events.length : recent;
    }
    const incoming = events.slice(st.lastSeenEventCount);
    let tacticalAlertsQueue: ReturnType<TacticalCoach["evaluate"]>["voiceAlerts"] = [];
    if (advanced) {
      this.ensureTacticalData(snapshot.activePlayerChampion, snapshot.activePlayerPosition, c.settings.logsDir);
      const tactical = this.tacticalCoach.evaluate(snapshot, {
        newEvents: incoming,
        catalog: this.itemCatalog,
        history: this.buildHistory,
        goldThreshold: c.settings.stalledGoldThreshold,
      });
      this.engineState.tactics = tactical.state;
      tacticalAlertsQueue = tactical.voiceAlerts;
    } else {
      this.engineState.tactics = undefined;
    }

    // Capture sessions independently of voice. Recheck the switch after asynchronous work.
    const allowed = () => this.running && this.state === st && configService.alertsEnabled();
    if (!allowed()) {
      this.deferred.clear();
      st.lastSeenEventCount = snapshot.events?.length ?? 0;
      st.lastAnalyzedGameTime = gameTime;
      st.lastActiveLevel = snapshot.activePlayerLevel;
      st.drainPendingTriggers();
      return;
    }
    const store = configService.getConfigStore();
    const coach = store.get("coach");
    const profile = personality(coach);
    const goals = store.get("goals") ?? {};
    const messages = store.get("messages");
    const general = messages.generico?.enabled !== false;
    const gap = frequencies[profile.frequency].gap;
    this.personality.observe(snapshot, previousKda);
    const llmEnabled = store.get("llm").activeProvider !== "none";
    if (general && !st.openingGreetingDone && gameTime < OPENING_MATCHUP_MAX_SECONDS) {
      st.openingGreetingDone = true;
      this.announce(this.personality.line("início", snapshot, profile, coach.messageMode, goals, c.pickModePhrase("inicioPartida")), gameTime);
      st.markGlobalSpeak?.(gameTime);
    }

    if (allowed() && general && !this.playback && !st.matchupDone && llmEnabled && (st.canSpeakGlobal?.(gameTime, gap) ?? true) && gameTime >= OPENING_MATCHUP_TARGET_SECONDS && gameTime < OPENING_MATCHUP_MAX_SECONDS) {
      st.matchupDone = true;
      try {
        const matchup = await c.getMatchupTip(snapshot, "live");
        if (matchup && allowed()) {
          st.markGlobalSpeak?.(gameTime);
          this.announce(matchup.message, gameTime, "heuristic", matchup.llmMs);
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

    // Do not announce the whole event history when opening the app mid-match.
    const { triggers: newTriggers, strategicContext } = await c.analyzeSnapshot(snapshot, st);
    if (!allowed()) return;
    if (advanced) {
      const timingHint = newTriggers.find(t => t.startsWith("gank timing:"));
      if (timingHint) {
        const tactical = this.tacticalCoach.evaluate(snapshot, {
          catalog: this.itemCatalog,
          history: this.buildHistory,
          goldThreshold: c.settings.stalledGoldThreshold,
          jungleTimingHint: timingHint,
        });
        this.engineState.tactics = tactical.state;
        tacticalAlertsQueue = [...tacticalAlertsQueue, ...tactical.voiceAlerts];
      }
      const order = { jungler: 0, power: 1, buy: 2, threat: 3 };
      const urgent = tacticalAlertsQueue
        .filter(a => st.canRepeatMessage(`tactic:${a.key}`, gameTime, a.cooldown))
        .sort((a, b) => order[a.kind] - order[b.kind])[0];
      if (urgent && !this.playback && (st.canSpeakGlobal?.(gameTime, Math.min(gap, 8)) ?? true) && allowed()) {
        st.markMessageSpoken(`tactic:${urgent.key}`, gameTime);
        st.markGlobalSpeak(gameTime);
        this.announce(urgent.text, gameTime);
        st.lastCoachingAt = gameTime;
        return;
      }
    }
    const personal = personalEvents(snapshot, previousKda);
    if (newTriggers.some(t => t.startsWith("você morreu"))) {
      const index = personal.indexOf("morte pessoal");
      if (index >= 0) personal.splice(index, 1);
    }
    if (respawned) personal.push("retorno pessoal");
    const objectiveKills = incoming.filter(e => e.EventTime === undefined || gameTime - Number(e.EventTime) <= 12)
      .map(e => e.EventName ?? "").filter(isObjectiveKill);
    if (personal.length || snapshot.activePlayerIsDead) this.commentary.cancel();
    const fresh = sortTriggersByUrgency([...newTriggers, ...objectiveKills]);
    const pending = [...this.deferred].filter(([, until]) => gameTime <= until).map(([trigger]) => trigger);
    const triggers = [...new Set([...personal, ...pending, ...fresh])].filter(trigger => {
      if (trigger === "ouro parado alto") return false;
      if ((trigger === "morte pessoal" || trigger.startsWith("você morreu") || trigger.startsWith("cuidado com ")) && respawned) return false;
      if (trigger.startsWith("você bateu powerspike") && messages.itemFechado?.enabled && fresh.some(t => t.startsWith("item fechado:"))) return false;
      if (isObjectiveKill(trigger) && fresh.some(t => t.startsWith("roubamos ") || t.startsWith("roubaram "))) return false;
      if (trigger === "retorno pessoal" && snapshot.activePlayerIsDead) return false;
      if (personal.length && (trigger.startsWith("ace ") || trigger.startsWith("first blood "))) return false;
      if (personal.includes("morte pessoal") && (trigger.startsWith("cuidado com ") || trigger.startsWith("você morreu"))) return false;
      return true;
    });
    if (snapshot.activePlayerGold >= c.settings.stalledGoldThreshold && this.personality.canMentionGold(snapshot)) {
      const reminder = triggers.indexOf("lembrete de mapa");
      triggers.splice(reminder < 0 ? triggers.length : reminder, 0, "ouro parado alto");
    }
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

    if (!dueForCoaching && triggers.length === 0 && !this.commentary.state.enabled && !profile.gossip) {
      await lg.log("loop_skip", { gameTime, reason: "sem gatilho e fora do intervalo" });
      return;
    }

    // Timers expire with the current reading. A capture or a personal event can wait briefly for speech.
    const categoryFor = (trigger: string) => liveCategory(trigger, c.detectCategory(trigger));
    const keyFor = (trigger: string) => repetitionKey(trigger, categoryFor(trigger));
    const candidates = triggers.filter(trigger => {
      if (!describeLive(trigger, snapshot)) return false;
      const category = categoryFor(trigger);
      const option = messages[category];
      if (option && !option.enabled) return false;
      if (!st.canRepeatMessage(keyFor(trigger), gameTime, option?.cooldownSeconds ?? c.getCategoryCooldown(category))) return false;
      if (!st.canRepeatGroup(category, gameTime)) return false;
      if (category === "mapa" && gameTime - st.lastSpeakGameTime < gap) return false;
      return true;
    });
    const free = !this.playback && (st.canSpeakGlobal?.(gameTime, gap) ?? true);
    const next = free ? candidates.shift() : undefined;
    const timer = next && ["abate pessoal", "assistência pessoal"].includes(next)
      ? candidates.find(isObjectiveTimer) : undefined;
    const deferred = new Map<string, number>();
    for (const trigger of candidates) {
      const category = categoryFor(trigger);
      if (category === "ouroParado" || category === "mapa" || isObjectiveTimer(trigger) ||
          (next && keyFor(next) === keyFor(trigger))) continue;
      const deadline = this.deferred.get(trigger) ?? gameTime + Math.max(16, gap + 5);
      deferred.set(trigger, deadline);
      if (deferred.size === 3) break;
    }
    this.deferred = deferred;
    if (!next) {
      if (free && general && !snapshot.activePlayerIsDead && gameTime - st.lastSpeakGameTime >= Math.max(gap, 15)) {
        const ai = this.commentary;
        if (ai.state.enabled && llmEnabled && gameTime >= 60) {
          const options = observations(snapshot, profile, goals);
          const comment = ai.take(gameTime, options);
          if (comment && allowed()) {
            st.markGlobalSpeak(gameTime);
            this.announce(comment.message, gameTime, comment.fallback ? "fallback" : "llm", comment.ms);
            return;
          }
          if (ai.due(gameTime)) {
            const { llm } = configService.getAll();
            if (llm.activeProvider !== "none") {
              const notify = () => {
                if (this.commentary === ai && this.running && this.state === st) {
                  this.send({ type: "status_change", status: this.engineState.status });
                }
              };
              const request = ai.request(gameTime, options, llm.providers[llm.activeProvider]);
              if (ai.state.status === "loading") {
                notify();
                void request.finally(notify);
                return;
              }
              void request;
            }
          }
        }
        if (this.personality.canChat(gameTime, st.lastSpeakGameTime, profile) && allowed()) {
          const aside = this.personality.line("conversa", snapshot, profile, coach.messageMode, goals);
          st.markGlobalSpeak(gameTime);
          this.announce(aside, gameTime);
          return;
        }
      }
      if (triggers.length) await lg.log("coach_silence", { gameTime, reason: candidates.length ? "intervalo de voz" : "sem aviso habilitado" });
      return;
    }

    // Coach decision
    let decision: CoachDecision;
    try {
      if (!allowed()) return;
      decision = await c.decideCoaching(snapshot, [next], strategicContext, "live");
      this.engineState.llmStatus = llmEnabled ? "idle" : "disabled";
    } catch (err) {
      this.engineState.llmStatus = llmEnabled ? "error" : "disabled";
      this.log({ type: "coach_error", gameTime, message: (err as Error).message });
      console.error("[Engine] Coach error:", (err as Error).message);
      return;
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
      const category = categoryFor(next);
      decision.message = this.personality.line(next, snapshot, profile, coach.messageMode, goals, decision.message);
      if (timer) {
        const [kills, , assists] = snapshot.activePlayerKda.split("/").map(Number);
        const lead = next === "abate pessoal" ? (kills === 1 ? "Primeiro abate!" : "Você já tem " + kills + " abates!")
          : assists === 1 ? "Primeira assistência!" : assists + " assistências!";
        decision.message = lead + " " + describeLive(timer, snapshot);
        st.markMessageSpoken(keyFor(timer), gameTime);
      }
      st.markMessageSpoken(keyFor(next), gameTime);
      st.markGlobalSpeak(gameTime);

      // Mark group cooldown if applicable
      const groupName = COOLDOWN_GROUPS[category];
      if (groupName) {
        st.markGroupSpoken(groupName, gameTime);
      }

      if (!allowed()) return;
      const source = decision.skippedLlm ? "heuristic" : decision.fallbackUsed ? "fallback" : "llm";
      this.announce(decision.message, gameTime, source, decision.llmMs ?? 0);
    } else {
      await lg.log("coach_silence", { gameTime, reason: decision.reason });
      this.log({ type: "coach_silence", gameTime, reason: decision.reason });
    }

    st.lastCoachingAt = gameTime;
  }

  // A long sentence must not block the next game reading.
  private playback: Promise<void> | null = null;

  private announce(message: string, gameTime: number, source: "heuristic" | "llm" | "fallback" = "heuristic", llmMs = 0) {
    if (this.playback) return;
    this.playback = this.speakAlert(message, gameTime, source, llmMs)
      .catch(() => this.log({ type: "engine_error", message: "Falha ao registrar o aviso de voz." }))
      .finally(() => { this.playback = null; });
  }

  private async speakAlert(message: string, gameTime: number, source: "heuristic" | "llm" | "fallback" = "heuristic", llmMs = 0) {
    const { core: c, state, logger } = this.requireRuntime();
    if (!this.running || !configService.alertsEnabled()) return;
    const sessionId = logger.sessionId;
    const review = this.review;
    const current = () => this.state === state && logger.sessionId === sessionId && this.review === review;
    this.updateLastMessage(message, source, llmMs, 0);
    if (this.engineState.voiceMuted) {
      this.engineState.ttsStatus = "idle";
      return;
    }
    this.engineState.ttsStatus = "speaking";
    this.send({ type: "tts_start", message });
    let tts: SpeakResult;
    try {
      tts = await c.speak(message);
    } catch {
      if (!current()) return;
      const error = "Não foi possível reproduzir o aviso. Teste a voz em Configurações.";
      this.engineState.ttsStatus = "error";
      this.send({ type: "tts_error", error });
      this.log({ type: "tts_error", gameTime, message: error });
      await logger.log("tts_error", { gameTime, provider: c.settings.ttsProvider, error });
      return;
    }
    if (!current()) return;
    this.engineState.ttsStatus = "idle";
    this.engineState.lastTTSMs = tts.generateMs ?? 0;
    this.send({ type: "tts_done", provider: tts.provider, generateMs: tts.generateMs });
    if (tts.provider === "disabled") return;
    this.log({ type: "coach_speak", gameTime, message, source });
    await logger.log("coach_speak", { gameTime, message, source });
    await logger.log("tts_success", {
      gameTime, provider: tts.provider, message, ttsGenerateMs: tts.generateMs, playMs: tts.playMs, llmMs,
    });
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
    this.clearMatch();
    this.state = null;
    this.setStatus("idle");
    console.log("[Engine] Stopped");
  }
}

export const engine = new Engine();
