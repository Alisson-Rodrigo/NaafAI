import { associateResults, localHistory, sessionDetail } from "../services/match-history";
import { SelectionService } from "../services/selection";
import { ChampionCatalog, findLeagueLock, recentRunes } from "../services/selection-data";
import { lcuRequest } from "../../core/extra/lcu";
import { riotCertificatePath } from "../../core/riot-tls";
import type { HistoryResult } from "../../shared/match";
import { RiotHistory } from "../services/riot-history";
import { ipcMain, dialog, app, type BrowserWindow } from "electron";
import { IPC } from "../../shared/channels";
import * as configService from "../services/config-service";
import { engine } from "../services/engine";
import { installPiper, PIPER_VOICES, getVoicesDir, getPiperDir } from "../services/piper-installer";
import { listPiperVoices, listElevenLabsVoices, listSystemVoices } from "../services/voice-list-service";
import { getLatestElevenLabsUsageSummary } from "../services/elevenlabs-usage-service";
import { getStartupState } from "../services/startup-state";
import { isVoiceProfile } from "../../shared/voice";
import path from "path";
import { pathToFileURL } from "node:url";

const TAG = "[IPC]";
function log(...args: unknown[]) { console.log(TAG, ...args); }

function normalizeTtsProvider(provider: string): "piper" | "elevenlabs" | "say" {
  const normalized = provider.trim().toLowerCase();
  if (normalized === "piper") return "piper";
  if (normalized === "elevenlabs") return "elevenlabs";
  return "say";
}

async function validateVoiceProfile(value: unknown) {
  if (!isVoiceProfile(value)) throw new Error("Voz inválida.");
  if (value.provider === "elevenlabs") {
    configService.validateSetting("tts.providers.elevenlabs.voiceId", value.voice);
    return value;
  }
  const options = value.provider === "piper" ? await listPiperVoices() : await listSystemVoices();
  if (!options.some(v => v.id === value.voice)) throw new Error("Voz indisponível.");
  return value;
}

function emitConfigChanged(mainWindow: BrowserWindow, configPath: string): void {
  mainWindow.webContents.send(IPC.CONFIG_CHANGED, { path: configPath });
}

export function registerIpcHandlers(mainWindow: BrowserWindow): void {
  const trustedURL = (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) ||
    pathToFileURL(path.join(__dirname, "../renderer/index.html")).href;
  const handle: typeof ipcMain.handle = (channel, listener) => {
    ipcMain.handle(channel, async (event, ...args) => {
      const frame = event.senderFrame;
      if (event.sender !== mainWindow.webContents || !frame || frame !== event.sender.mainFrame ||
          new URL(frame.url).href.split("#")[0] !== new URL(trustedURL).href.split("#")[0]) {
        throw new Error("Origem não autorizada.");
      }
      try {
        return await listener(event, ...args);
      } catch {
        throw new Error("Não foi possível concluir a operação.");
      }
    });
  };

  const history = new RiotHistory();
  const catalog = new ChampionCatalog();
  const selection = new SelectionService({
    locate: findLeagueLock,
    playing: () => engine.engineState.gameDetected,
    request: (lock, route, method, body) =>
      lcuRequest(lock, riotCertificatePath(app.isPackaged, app.getAppPath(), process.resourcesPath), route, method, body),
    catalog: () => catalog.load(),
    history: owner => history.forDraft(owner, configService.getConfigStore().get("riot")?.platform ?? "br1"),
    saved: (owner, name) => recentRunes(path.join(configService.getConfigStore().get("logging").logsDir, "game"), owner, name),
  });
  handle(IPC.DRAFT_READ, () => selection.read());
  handle(IPC.DRAFT_CLOSE, () => selection.close());
  handle(IPC.DRAFT_APPLY, (_event, ticket: unknown) => selection.apply(ticket));

  // ── Config ──────────────────────────────────────────
  handle(IPC.CONFIG_GET, () => {
    return configService.getPublicConfig();
  });

  handle(IPC.CONFIG_SET, async (_e, configPath: string, value: unknown) => {
    if (configPath === "tts.profile") {
      const profile = await validateVoiceProfile(value);
      const store = configService.getConfigStore();
      // Read the stored record so sealed credentials remain sealed. Commit all choices in one write.
      const tts = store.get("tts");
      tts.activeProvider = profile.provider;
      if (profile.provider !== "elevenlabs") {
        tts.speed = profile.speed;
        tts.pitch = profile.pitch;
      }
      tts.volume = profile.volume;
      if (profile.provider === "system") tts.providers.system.voice = profile.voice;
      else if (profile.provider === "piper") tts.providers.piper.modelPath = profile.voice;
      else tts.providers.elevenlabs.voiceId = profile.voice;
      store.set("tts", tts);
    } else {
      configService.validateSetting(configPath, value);
      configService.setPath(configPath, value);
    }
    if (configPath.startsWith("riot.")) history.clear();
    if (!configPath.startsWith("goals.")) engine.syncConfig(configPath);
    emitConfigChanged(mainWindow, configPath);
  });

  handle(IPC.CONFIG_RESET, () => {
    log("config:reset");
    history.clear();
    selection.close();
    configService.reset();
    engine.syncConfig();
    emitConfigChanged(mainWindow, "config");
  });

  // ── Engine ──────────────────────────────────────────
  handle(IPC.ENGINE_START, async () => {
    log("engine:start");
    await engine.start();
  });

  handle(IPC.ENGINE_STOP, () => {
    log("engine:stop");
    engine.stop();
  });

  handle(IPC.ENGINE_COMMENTARY, (_event, enabled: unknown) =>
    typeof enabled === "boolean" && engine.setMatchCommentary(enabled));
  handle(IPC.ENGINE_STATUS, () => engine.engineState);

  // ── Logs ────────────────────────────────────────────
  handle(IPC.LOGS_GET, () => []);
  handle(IPC.ELEVENLABS_USAGE_GET, async () => {
    try {
      const config = configService.getAll();
      return await getLatestElevenLabsUsageSummary(config.logging.logsDir);
    } catch (error) {
      console.error(TAG, "elevenlabs:usage:get error:", (error as Error).message);
      return null;
    }
  });
  handle(IPC.LOGS_CLEAR, () => {});

  // ── Match Analysis ──────────────────────────────────
  const gameDir = () => path.join(configService.getConfigStore().get("logging").logsDir, "game");
  const afterMatch = async <T>(read: () => Promise<T>) => {
    if (engine.engineState.gameDetected) return null;
    const review = engine.finishedMatch;
    const result = await read();
    return engine.engineState.gameDetected || engine.finishedMatch !== review ? null : result;
  };
  handle(IPC.MATCH_LIST, () => afterMatch(() =>
    localHistory(gameDir(), configService.getConfigStore().get("goals"), engine.finishedMatch?.riotId)));
  handle(IPC.MATCH_GET, (_event, sessionId: unknown) =>
    typeof sessionId === "string" ? afterMatch(() => sessionDetail(gameDir(), sessionId)) : null);

  handle(IPC.RIOT_HISTORY, async (): Promise<HistoryResult> => {
    const review = engine.finishedMatch;
    if (!review?.riotId || engine.engineState.gameDetected) return { ok: false, reason: "unavailable" };
    const riot = configService.getAll().riot;
    const result = await history.load(review.riotId, riot?.apiKey || "", riot?.platform ?? "br1", review.abort.signal);
    if (result.ok && !review.abort.signal.aborted && !engine.engineState.gameDetected) {
      try {
        await associateResults(gameDir(), review.riotId, result.matches, review.abort.signal);
      } catch { result.syncFailed = true; }
    }
    return engine.engineState.gameDetected || engine.finishedMatch !== review ? { ok: false, reason: "unavailable" } : result;
  });

  handle(IPC.MATCH_LAST, () => afterMatch(async () => {
    const review = engine.finishedMatch;
    if (review && !review.sessionId) return null;
    return sessionDetail(gameDir(), review?.sessionId);
  }));

  // ── Voice listing ───────────────────────────────────
  handle(IPC.VOICES_LIST_PIPER, async () => {
    const voices = await listPiperVoices();
    log("voices:list-piper found", voices.length, "voices");
    return voices;
  });

  handle(IPC.VOICES_LIST_ELEVENLABS, async () => {
    const key = configService.getAll().tts.providers.elevenlabs.apiKey;
    if (!key) return [];
    try {
      return await listElevenLabsVoices(key);
    } catch {
      return [];
    }
  });

  handle(IPC.VOICES_LIST_SYSTEM, async () => {
    const voices = await listSystemVoices();
    log("voices:list-system found", voices.length, "voices");
    return voices;
  });

  // ── TTS Test ────────────────────────────────────────
  let previewing = false;
  handle(IPC.TTS_TEST, async (_e, provider: string, text: string, draft?: unknown) => {
    if (!["elevenlabs", "piper", "system", "say"].includes(provider) ||
        typeof text !== "string" || !text.trim() || text.length > 2000) throw new Error("Prévia inválida.");
    if (previewing || engine.engineState.ttsStatus === "speaking") return { ok: false, error: "Aguarde a fala atual terminar." };
    previewing = true;
    try {
      const profile = draft === undefined ? undefined : await validateVoiceProfile(draft);
      if (profile && profile.provider !== provider) throw new Error();
      const tts = provider === "elevenlabs" ? configService.getAll().tts : configService.getConfigStore().get("tts");
      const volume = profile?.volume ?? tts.volume;
      if (volume === 0) return { ok: false, error: "Aumente o volume para ouvir a prévia." };
      const { speak } = await import("../../core/voice");
      const result = await speak(text, {
        ttsProvider: normalizeTtsProvider(provider), ttsEnabled: true, ttsVolume: volume,
        ttsSpeed: profile?.speed ?? tts.speed ?? 1, ttsPitch: profile?.pitch ?? tts.pitch ?? 0,
        ttsVoice: profile?.provider === "system" ? profile.voice : tts.providers.system.voice,
        piperExecutable: tts.providers.piper.executablePath, piperSpeaker: tts.providers.piper.speaker,
        piperModelPath: profile?.provider === "piper" ? profile.voice : tts.providers.piper.modelPath,
        elevenlabsApiKey: provider === "elevenlabs" ? tts.providers.elevenlabs.apiKey : "",
        elevenlabsVoiceId: profile?.provider === "elevenlabs" ? profile.voice : tts.providers.elevenlabs.voiceId,
      });
      return { ok: true, provider: result.provider, generateMs: result.generateMs };
    } catch (error) {
      const status = /ElevenLabs HTTP (\d{3})/.exec(String(error))?.[1];
      return { ok: false, error: status ? "ElevenLabs HTTP " + status : "Falha na prévia. Confira a voz instalada e a saída de áudio." };
    } finally {
      previewing = false;
    }
  });

  // ── LLM Test ────────────────────────────────────────
  handle(IPC.LLM_TEST, async (_e, provider: string) => {
    if (!["zai", "openai", "gemini"].includes(provider)) throw new Error("Provedor inválido.");
    try {
      const config = configService.getAll();
      const providerKey = provider as "zai" | "openai" | "gemini";
      const pConfig = config.llm.providers[providerKey];
      if (!pConfig?.apiKey) {
        log("llm:test no API key for", provider);
        return { ok: false, error: "API key não configurada" };
      }

      const OpenAI = (await import("openai")).default;
      const baseURL = pConfig.endpoint.replace(/\/chat\/completions\/?$/, "");
      const client = new OpenAI({ apiKey: pConfig.apiKey, baseURL });

      const start = Date.now();
      await client.chat.completions.create({
        model: pConfig.model,
        messages: [{ role: "user", content: "Responda apenas: OK" }],
        max_tokens: 10,
      });
      const ms = Date.now() - start;
      return { ok: true, response: "OK", ms };
    } catch {
      return { ok: false, error: "Falha no teste de IA. Confira a chave e o provedor." };
    }
  });

  // ── LLM Coaching Test ──────────────────────────────
  handle(IPC.LLM_TEST_COACHING, async () => {
    try {
      const cfg = configService.getAll();
      if (cfg.llm.activeProvider === "none") {
        return { ok: false, error: "LLM não configurada" };
      }

      const [coachMod, configMod] = await Promise.all([
        import("../../core/coach"),
        import("../../core/config"),
      ]);

      const llm = cfg.llm.providers[cfg.llm.activeProvider];
      configMod.settings.zaiApiKey = llm.apiKey;
      configMod.settings.zaiEndpoint = llm.endpoint;
      configMod.settings.zaiModel = llm.model;
      configMod.settings.coachMessageMode = cfg.coach.messageMode;

      const tip = await coachMod.getMatchupTip({
        gameTime: 50,
        activePlayerName: "Jogador",
        activePlayerChampion: "Jinx",
        activePlayerLevel: 3,
        activePlayerIsDead: false,
        activePlayerRespawnTimer: 0,
        activePlayerGold: 1200,
        activePlayerTeam: "ORDER",
        activePlayerKda: "1/0/2",
        activePlayerPosition: "BOTTOM",
        alliedPlayers: [],
        enemyPlayers: [
          { summonerName: "E1", championName: "Draven", level: 3, kills: 2, deaths: 0, assists: 1, creepScore: 30, currentGold: 1500, items: [], position: "BOTTOM", wardScore: 0 },
          { summonerName: "E2", championName: "Leona", level: 3, kills: 0, deaths: 1, assists: 2, creepScore: 10, currentGold: 800, items: [], position: "UTILITY", wardScore: 0 },
          { summonerName: "E3", championName: "Zed", level: 4, kills: 3, deaths: 0, assists: 0, creepScore: 45, currentGold: 2000, items: [], position: "MIDDLE", wardScore: 0 },
          { summonerName: "E4", championName: "Darius", level: 3, kills: 0, deaths: 0, assists: 0, creepScore: 35, currentGold: 1100, items: [], position: "TOP", wardScore: 0 },
          { summonerName: "E5", championName: "Lee Sin", level: 4, kills: 1, deaths: 0, assists: 1, creepScore: 25, currentGold: 1300, items: [], position: "JUNGLE", wardScore: 0 },
        ],
        events: []
      });

      if (!tip) {
        return { ok: false, error: "LLM retornou resposta vazia" };
      }

      return { ok: true, message: tip.message, llmMs: tip.llmMs };
    } catch (err) {
      return { ok: false, error: "Não foi possível gerar a prévia." };
    }
  });

  // ── Piper ───────────────────────────────────────────
  handle(IPC.PIPER_AVAILABLE_VOICES, () => PIPER_VOICES);

  handle(IPC.PIPER_INSTALL, async (_e, voiceId: string) => {
    if (!PIPER_VOICES.some(voice => voice.id === voiceId)) throw new Error("Voz inválida.");
    const result = await installPiper(voiceId, mainWindow);
    if (result.ok && !configService.getConfigStore().get("app").onboardingCompleted) {
      const voice = PIPER_VOICES.find((v) => v.id === voiceId);
      if (voice) {
        const voicesDir = getVoicesDir();
        const piperDir = getPiperDir();
        const exePath = path.join(piperDir, "piper.exe");
        const modelPath = path.join(voicesDir, `${voice.file}.onnx`);
        configService.setPath("tts.providers.piper.executablePath", exePath);
        configService.setPath("tts.providers.piper.modelPath", modelPath);
        emitConfigChanged(mainWindow, "tts.providers.piper.executablePath");
        emitConfigChanged(mainWindow, "tts.providers.piper.modelPath");
        log("piper:install success. exe:", exePath, "model:", modelPath);
      }
    } else if (!result.ok) {
      console.error(TAG, "piper:install failed");
    }
    return result;
  });

  // ── System ──────────────────────────────────────────
  handle(IPC.DIALOG_SELECT_DIR, async () => {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
    return result.canceled ? null : result.filePaths[0];
  });

  handle(IPC.APP_VERSION, () => app.getVersion());

  handle(IPC.APP_GET_STARTUP_STATE, () => {
    const startup = getStartupState();
    log("app:getStartupState", startup);
    return startup;
  });

  handle(IPC.APP_COMPLETE_ONBOARDING, () => {
    log("app:completeOnboarding");
    configService.setPath("app.onboardingCompleted", true);
    emitConfigChanged(mainWindow, "app.onboardingCompleted");
  });

  log("All IPC handlers registered");
}
