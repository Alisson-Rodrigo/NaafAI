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
import { populateEnvFromConfig } from "../lib/settings-bridge";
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

  // ── Config ──────────────────────────────────────────
  handle(IPC.CONFIG_GET, () => {
    return configService.getPublicConfig();
  });

  handle(IPC.CONFIG_SET, (_e, configPath: string, value: unknown) => {
    configService.validateSetting(configPath, value);
    configService.setPath(configPath, value);
    engine.syncConfig();
    emitConfigChanged(mainWindow, configPath);
  });

  handle(IPC.CONFIG_RESET, () => {
    log("config:reset");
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
  handle(IPC.MATCH_LIST, () => []);
  handle(IPC.MATCH_GET, () => null);

  const history = new RiotHistory();
  handle(IPC.RIOT_HISTORY, async (): Promise<HistoryResult> => {
    const review = engine.finishedMatch;
    if (!review?.riotId || engine.engineState.gameDetected) return { ok: false, reason: "unavailable" };
    const riot = configService.getAll().riot;
    return history.load(review.riotId, riot?.apiKey || "", riot?.platform ?? "br1", review.abort.signal);
  });

  handle(IPC.MATCH_LAST, async () => {
    if (engine.engineState.gameDetected) return null;
    const review = engine.finishedMatch;
    if (review && !review.sessionId) return null;
    try {
      const gameDir = path.join(configService.getAll().logging.logsDir, "game");
      const mod = await import("../../core/match-analyzer");
      const id = review?.sessionId ?? (await mod.listSessionSummaries(gameDir))[0]?.sessionId;
      if (!id) return null;
      const analysis = await mod.getSessionAnalysis(gameDir, id);
      return engine.engineState.gameDetected || engine.finishedMatch !== review ? null : analysis;
    } catch {
      return null;
    }
  });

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
  handle(IPC.TTS_TEST, async (_e, _provider: string, text: string) => {
    if (!["elevenlabs", "piper", "system", "say"].includes(_provider) ||
        typeof text !== "string" || !text.trim() || text.length > 2000) throw new Error("Prévia inválida.");
    try {
      populateEnvFromConfig();
      const config = configService.getAll();
      const configProvider =
        config.tts.activeProvider === "piper"
          ? "piper"
          : config.tts.activeProvider === "elevenlabs"
            ? "elevenlabs"
            : "say";
      const requestedProvider = normalizeTtsProvider(_provider);
      const ttsProvider = requestedProvider;

      if (requestedProvider !== configProvider) {
        log("tts:test provider mismatch", "requested:", requestedProvider, "config:", configProvider);
      }

      // Recover gracefully when Piper is selected but modelPath was never set.
      if (ttsProvider === "piper" && !config.tts.providers.piper.modelPath) {
        const piperVoices = await listPiperVoices();
        if (piperVoices.length > 0) {
          const fallbackModelPath = piperVoices[0].id;
          configService.setPath("tts.providers.piper.modelPath", fallbackModelPath);
          log("tts:test auto-selected piper model:", fallbackModelPath);
        }
      }

      const configMod = await import("../../core/config");
      const currentConfig = configService.getAll();

      // Mutate cached settings to reflect current config
      configMod.settings.ttsProvider = ttsProvider;
      configMod.settings.ttsEnabled = true;
      configMod.settings.ttsVolume = currentConfig.tts.volume;
      configMod.settings.piperExecutable = currentConfig.tts.providers.piper.executablePath;
      configMod.settings.piperModelPath = currentConfig.tts.providers.piper.modelPath;
      configMod.settings.piperSpeaker = currentConfig.tts.providers.piper.speaker;
      configMod.settings.elevenlabsApiKey = currentConfig.tts.providers.elevenlabs.apiKey;
      configMod.settings.elevenlabsVoiceId = currentConfig.tts.providers.elevenlabs.voiceId;
      configMod.settings.ttsVoice = currentConfig.tts.providers.system.voice;

      log(
        "tts:test using",
        ttsProvider,
        "voiceId:",
        currentConfig.tts.providers.elevenlabs.voiceId || "(none)",
        "systemVoice:",
        currentConfig.tts.providers.system.voice || "(default)",
        "piperModel:",
        currentConfig.tts.providers.piper.modelPath || "(none)"
      );

      const voiceMod = await import("../../core/voice");
      const result = await voiceMod.speak(text);
      log("tts:test success, provider:", result?.provider, "generateMs:", result?.generateMs);
      return { ok: true, provider: result?.provider, generateMs: result?.generateMs };
    } catch (error) {
      const status = /ElevenLabs HTTP (\d{3})/.exec(String(error))?.[1];
      return { ok: false, error: status ? "ElevenLabs HTTP " + status : "Falha no teste de voz." };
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
    if (result.ok) {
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
    } else {
      console.error(TAG, "piper:install failed:", result.error);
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
