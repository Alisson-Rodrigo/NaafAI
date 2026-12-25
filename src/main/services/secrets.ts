import { safeStorage } from "electron";
import type { FerroConfig } from "../../shared/types";

const PREFIX = "naafai:s1:";
export const secretPaths = [
  "llm.providers.zai.apiKey", "llm.providers.openai.apiKey", "llm.providers.gemini.apiKey",
  "tts.providers.elevenlabs.apiKey", "riot.apiKey",
] as const;
export function isSecret(path: string): boolean {
  return secretPaths.some(key => path === key);
}

function requireStorage() {
  if (!safeStorage?.isEncryptionAvailable() ||
      (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text")) {
    throw new Error("Armazenamento seguro indisponível.");
  }
}

export function seal(key: unknown): string {
  if (typeof key !== "string" || key.length > 4096 || /[\r\n\0]/.test(key)) {
    throw new Error("Credencial inválida.");
  }
  const text = key.trim();
  if (!text) return "";
  try {
    requireStorage();
    const encrypted = safeStorage.encryptString(text);
    if (safeStorage.decryptString(encrypted) !== text) throw new Error();
    return PREFIX + encrypted.toString("base64");
  } catch {
    throw new Error("Não foi possível proteger a credencial.");
  }
}

function fields(cfg: FerroConfig) {
  return [cfg.llm.providers.zai, cfg.llm.providers.openai, cfg.llm.providers.gemini,
    cfg.tts.providers.elevenlabs, cfg.riot];
}

// Prepare a whole new record before writing anything. A failed migration keeps the old file intact.
export function migrateSecrets(raw: FerroConfig): FerroConfig | undefined {
  const copy = structuredClone(raw);
  let changed = false;
  for (const field of fields(copy)) {
    if (field?.apiKey && !field.apiKey.startsWith(PREFIX)) {
      field.apiKey = seal(field.apiKey);
      changed = true;
    }
  }
  return changed ? copy : undefined;
}

export function readConfig(raw: FerroConfig, forUI = false): FerroConfig {
  const copy = structuredClone(raw);
  for (const field of fields(copy)) {
    if (!field) continue;
    const saved = field.apiKey;
    field.apiKey = "";
    if (forUI) field.hasApiKey = false;
    if (!saved) continue;
    try {
      requireStorage();
      if (!saved.startsWith(PREFIX)) throw new Error();
      const value = safeStorage.decryptString(Buffer.from(saved.slice(PREFIX.length), "base64"));
      if (forUI) field.hasApiKey = Boolean(value);
      else field.apiKey = value;
    } catch {
      copy.credentialsLocked = true;
    }
  }
  return copy;
}
