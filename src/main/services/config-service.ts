import { styles, frequencies, personality } from "../../shared/personality";
import { roleLabels, validGoals } from "../../shared/history";
import { platforms } from "../../shared/match";
import path from "path";
import { PROFILE_DIR } from "./profile";
import { isSecret, migrateSecrets, readConfig, seal } from "./secrets";
import Store from "electron-store";
import type { FerroConfig } from "../../shared/types";


const DEFAULT_CONFIG: FerroConfig = {
  goals: {},
  riot: { apiKey: "", platform: "br1" },
  llm: {
    activeProvider: "none",
    providers: {
      zai: {
        apiKey: "",
        endpoint: "https://api.z.ai/api/coding/paas/v4/chat/completions",
        model: "glm-5",
      },
      openai: {
        apiKey: "",
        endpoint: "https://api.openai.com/v1/chat/completions",
        model: "gpt-4o-mini",
      },
      gemini: {
        apiKey: "",
        endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        model: "gemini-2.0-flash",
      },
    },
  },
  tts: {
    activeProvider: "piper",
    volume: 0.8,
    speed: 1,
    pitch: 0,
    providers: {
      piper: {
        executablePath: path.join(PROFILE_DIR, "piper", "piper.exe"),
        modelPath: "",
        speaker: -1,
      },
      elevenlabs: { apiKey: "", voiceId: "" },
      system: { voice: "Microsoft Maria Desktop" },
    },
  },
  coach: {
    ...personality({}),
    messageMode: "serio",
    tacticalAlerts: false,
    advancedTactics: false,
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
    objetivo: { enabled: true, cooldownSeconds: 15 },
    torre: { enabled: true, cooldownSeconds: 30 },
    torrePerdida: { enabled: true, cooldownSeconds: 30 },
    morteJogador: { enabled: true, cooldownSeconds: 90 },
    morteStreak: { enabled: true, cooldownSeconds: 180 },
    itemFechado: { enabled: true, cooldownSeconds: 30 },
    inimigoItem: { enabled: true, cooldownSeconds: 60 },
    powerspike: { enabled: true, cooldownSeconds: 60 },
    mapa: { enabled: true, cooldownSeconds: 50 },
    inimigoFed: { enabled: true, cooldownSeconds: 120 },
    inimigoBuild: { enabled: true, cooldownSeconds: 120 },
    ouroParado: { enabled: true, cooldownSeconds: 120 },
    levelUp: { enabled: true, cooldownSeconds: 30 },
    inibidor: { enabled: true, cooldownSeconds: 60 },
    generico: { enabled: true, cooldownSeconds: 30 },
  },
  logging: {
    logsDir: path.join(PROFILE_DIR, "logs"),
    logSnapshots: true,
    logLlmPayloads: false,
  },
  app: {
    onboardingCompleted: false,
    windowBounds: null,
  },
};

let store: Store<FerroConfig>;

export function initConfigStore(): Store<FerroConfig> {
  store = new Store<FerroConfig>({
    name: "config",
    defaults: DEFAULT_CONFIG,
  });
  try {
    const migrated = migrateSecrets(store.store);
    if (migrated) store.store = migrated;
  } catch {
    console.warn("Credenciais legadas bloqueadas. A migração não foi concluída.");
  }
  return store;
}

export function getConfigStore(): Store<FerroConfig> {
  if (!store) return initConfigStore();
  return store;
}

export function getAll(): FerroConfig {
  return readConfig(getConfigStore().store);
}

export function getPublicConfig(): FerroConfig {
  return readConfig(getConfigStore().store, true);
}

export function setPath(path: string, value: unknown): void {
  const stored = isSecret(path) ? seal(value) : value;
  // Internal setup also uses setPath, so secrets must be sealed here regardless of caller.
  getConfigStore().set(path as keyof FerroConfig, stored as never);
}

export function validateSetting(key: string, value: unknown): void {
  const reject = () => { throw new Error("Configuração inválida."); };
  if (typeof key !== "string") return reject();
  if (key.startsWith("goals.")) {
    if (!Object.hasOwn(roleLabels, key.slice(6)) || !validGoals(value)) reject();
    return;
  }
  if (isSecret(key)) {
    if (typeof value !== "string") reject();
    return;
  }
  if (key === "coach.style" && typeof value === "string" && Object.hasOwn(styles, value)) return;
  if (key === "coach.frequency" && typeof value === "string" && Object.hasOwn(frequencies, value)) return;
  if ((key === "coach.gossip" || key === "coach.muted") && typeof value === "boolean") return;
  if (key === "messages") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return reject();
    const entries = Object.entries(value);
    if (entries.length !== Object.keys(DEFAULT_CONFIG.messages).length) return reject();
    for (const [id, setting] of entries) {
      if (!Object.hasOwn(DEFAULT_CONFIG.messages, id) || !setting || typeof setting !== "object" ||
          Object.keys(setting).length !== 2 || typeof setting.enabled !== "boolean" ||
          !Number.isInteger(setting.cooldownSeconds) || setting.cooldownSeconds < 5 || setting.cooldownSeconds > 600) reject();
    }
    return;
  }
  if (["logging.logSnapshots", "logging.logLlmPayloads", "coach.tacticalAlerts", "coach.advancedTactics"].includes(key) && typeof value === "boolean") return;
  if (key === "tts.volume" && typeof value === "number" && value >= 0 && value <= 1) return;
  if (typeof value !== "string" || value.length > 1024 || /[\r\n\0]/.test(value)) return reject();
  if (key === "riot.platform" && Object.hasOwn(platforms, value)) return;
  if (key === "llm.activeProvider" && ["none","zai","gemini","openai"].includes(value)) return;
  if (key === "tts.activeProvider" && ["system","piper","elevenlabs"].includes(value)) return;
  if (key === "coach.messageMode" && ["serio","meme","puto"].includes(value)) return;
  if (/^llm\.providers\.(zai|gemini|openai)\.model$/.test(key)) return;
  if (key === "tts.providers.elevenlabs.voiceId" && /^[a-zA-Z0-9_-]{0,128}$/.test(value)) return;
  if (key === "tts.providers.system.voice" || key === "tts.providers.piper.modelPath") return;
  reject();
}

export function alertsEnabled(): boolean {
  return getConfigStore().get("coach")?.tacticalAlerts === true;
}

export function advancedTacticsEnabled(): boolean {
  return getConfigStore().get("coach")?.advancedTactics === true;
}

export function reset(): void {
  getConfigStore().clear();
}
