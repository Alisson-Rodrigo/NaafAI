import type { CoachDecision, GameSnapshot } from "./types";

// Only facts the player can already see. Never speak arbitrary triggers or model text.
function describe(trigger: string, snapshot: GameSnapshot): string {
  if (trigger.startsWith("level up chave:")) return "Você chegou ao nível " + snapshot.activePlayerLevel + ".";
  if (trigger.startsWith("item fechado:")) return "Item concluído.";
  if (trigger === "ouro parado alto") return "Você tem " + Math.floor(snapshot.activePlayerGold) + " de ouro.";
  if (trigger.startsWith("você morreu") || trigger.startsWith("cuidado com ")) return "Seu placar é " + snapshot.activePlayerKda + ".";
  if (trigger === "perdemos inibidor") return "Inibidor aliado destruído.";
  if (trigger === "pegamos inibidor inimigo") return "Inibidor inimigo destruído.";
  if (trigger === "first blood aliado") return "Primeiro abate da sua equipe.";
  if (trigger === "first blood inimigo") return "Primeiro abate da equipe adversária.";
  if (trigger === "vitória") return "Vitória!";
  if (trigger === "derrota") return "Partida encerrada com derrota.";
  return "";
}

export function liveDecision(snapshot: GameSnapshot, triggers: string[]): CoachDecision {
  let message = "";
  let priority: string | null = null;
  for (const trigger of triggers) {
    message = describe(trigger, snapshot);
    if (message) { priority = trigger; break; }
  }
  return {
    priority, message, shouldSpeak: Boolean(message), reason: "aviso local",
    prompt: "", rawModelMessage: "", fallbackUsed: false, skippedLlm: true,
    llmError: null, llmMs: 0, llmTokens: null,
  };
}
