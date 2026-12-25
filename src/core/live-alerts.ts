import type { CoachDecision, GameSnapshot } from "./types";

const objectives: Record<string, string> = {
  DragonKill: "O dragão foi abatido.", BaronKill: "O Barão foi abatido.",
  HeraldKill: "O Arauto foi abatido.", RiftHeraldKill: "O Arauto foi abatido.",
  HordeKill: "Uma Vastilarva foi abatida.", VoidGrubKill: "Uma Vastilarva foi abatida.",
};

const lanes: Record<string, string> = { mid: " do meio", bot: " da rota inferior", top: " da rota superior", side: "" };

export function isObjectiveKill(name: string): boolean {
  return Object.hasOwn(objectives, name);
}

export function isObjectiveTimer(trigger: string): boolean {
  return /^(dragão|barão|arauto|vastilarvas) (em |nasceu agora)/.test(trigger);
}

function score(snapshot: GameSnapshot) {
  const [kills, deaths, assists] = (snapshot.activePlayerKda ?? "0/0/0").split("/").map(Number);
  return { kills, deaths, assists };
}

// Derive personal events from changes to the local scoreboard. Names can be missing or ambiguous.
export function personalEvents(snapshot: GameSnapshot, previousKda?: string): string[] {
  if (!previousKda) return [];
  const [kills, deaths, assists] = previousKda.split("/").map(Number);
  const next = score(snapshot);
  const events: string[] = [];
  if (next.deaths > deaths) events.push("morte pessoal");
  if (next.kills > kills) events.push("abate pessoal");
  else if (next.assists > assists) events.push("assistência pessoal");
  return events;
}

export function liveCategory(trigger: string, detected: string): string {
  if (trigger === "morte pessoal") return "morteJogador";
  if (trigger === "retorno pessoal") return "generico";
  if (trigger === "abate pessoal" || trigger === "assistência pessoal") return "generico";
  if (Object.hasOwn(objectives, trigger) || detected === "objetivoRoubo") return "objetivo";
  if (["csAlerta", "wardAlerta"].includes(detected)) return "mapa";
  if (["ace", "firstBlood", "fimDeJogo"].includes(detected)) return "generico";
  if (detected === "inibidorRespawn") return "inibidor";
  return detected;
}

// Compare scoreboard readings roughly a minute apart, without inventing data across gaps.
export class FarmPace {
  private samples: { time: number; cs: number }[] = [];

  read(time: number, cs: number): number | undefined {
    const last = this.samples.at(-1);
    if (last && (time < last.time || cs < last.cs || time - last.time > 20)) this.samples = [];
    this.samples = this.samples.filter(s => time - s.time <= 65);
    const previous = this.samples.find(s => time - s.time >= 55);
    if (last?.time !== time) this.samples.push({ time, cs });
    return previous?.cs;
  }
}

function farm(snapshot: GameSnapshot): string {
  const cs = snapshot.activePlayerCs ?? 0;
  const rate = (cs * 60 / Math.max(1, snapshot.gameTime)).toFixed(1).replace(/\.0$/, "").replace(".", ",");
  const before = snapshot.csOneMinuteAgo;
  if (before !== undefined && before < cs) {
    return `No último minuto, seu placar de tropas subiu de ${before} para ${cs}.`;
  }
  return `Sua média é de ${rate} tropas por minuto.`;
}

// Only fixed sentences and the player's own counters are spoken, never arbitrary trigger text.
export function describeLive(trigger: string, snapshot: GameSnapshot): string {
  const { kills, deaths, assists } = score(snapshot);
  if (trigger === "retorno pessoal") return snapshot.activePlayerIsDead ? "" : "Você voltou à partida. Seu nível é " + snapshot.activePlayerLevel + ".";
  if (trigger === "abate pessoal") {
    if (kills === 1) return "Boa! Você conseguiu seu primeiro abate.";
    if (deaths === 0) return `Você já tem ${kills} abates e nenhuma morte.`;
    return `Boa! Agora são ${kills} abates e ${deaths === 1 ? "uma morte" : deaths + " mortes"}.`;
  }
  if (trigger === "assistência pessoal") {
    const total = kills + assists;
    return total === 1 ? "Sua primeira assistência!" : `Com essa assistência, você participou de ${total} abates.`;
  }
  if (trigger === "morte pessoal" || trigger.startsWith("você morreu") || trigger.startsWith("cuidado com ")) {
    const seconds = Math.ceil(snapshot.activePlayerRespawnTimer);
    const count = deaths === 1 ? "Primeira morte." : `Você morreu ${deaths} vezes.`;
    return snapshot.activePlayerIsDead && seconds > 3 ? count + ` Você volta em cerca de ${seconds} segundos.` : count;
  }
  if (trigger === "lembrete de mapa") {
    if (snapshot.activePlayerIsDead) return "";
    if (snapshot.gameTime >= 120 && snapshot.activePlayerCs) return farm(snapshot);
    if (snapshot.gameTime >= 120) {
      const vision = snapshot.alliedPlayers.find(p => p.summonerName === snapshot.activePlayerName)?.wardScore;
      if (vision && vision >= 1) return "Sua pontuação de visão chegou a " + Math.floor(vision) + ".";
      return "Como está a visão perto dos objetivos?";
    }
    return "Como está a visão no seu minimapa?";
  }
  if (trigger === "cs alerta") return farm(snapshot);
  if (trigger === "ward alerta") {
    const player = snapshot.alliedPlayers.find(p => p.summonerName === snapshot.activePlayerName);
    if (!player || !Number.isFinite(player.wardScore)) return "";
    return "Sua pontuação de visão é " + Math.floor(player.wardScore) + ".";
  }
  if (trigger === "ult disponível" || trigger.startsWith("level up chave:")) return "Você chegou ao nível " + snapshot.activePlayerLevel + ".";
  if (trigger.startsWith("item fechado:")) {
    const name = trigger.slice("item fechado: ".length);
    const own = snapshot.alliedPlayers.find(p => p.summonerName === snapshot.activePlayerName);
    return own?.items.some(i => i.name === name) && /^[\p{L} '\-]{2,42}$/u.test(name)
      ? "Item concluído. " + name + "." : "Item concluído.";
  }
  const spike = /^você bateu powerspike de ([1-3]) itens?$/.exec(trigger);
  if (spike) return spike[1] === "1" ? "Primeiro item principal concluído." : spike[1] + " itens principais concluídos.";
  if (trigger === "ouro parado alto") return "Você tem " + Math.floor(snapshot.activePlayerGold) + " de ouro.";
  if (trigger === "perdemos inibidor") return "Inibidor aliado destruído.";
  if (trigger === "pegamos inibidor inimigo") return "Inibidor inimigo destruído.";
  if (trigger === "inibidor inimigo voltou") return "O inibidor adversário voltou.";
  if (trigger === "first blood aliado") return "O primeiro abate foi da sua equipe.";
  if (trigger === "first blood inimigo") return "O primeiro abate foi da equipe adversária.";
  if (trigger === "ace aliado") return "Toda a sua equipe foi abatida.";
  if (trigger === "ace inimigo" || trigger.startsWith("ace inimigo:")) return "A equipe adversária inteira foi abatida.";
  const tower = /^(perdemos|caiu) torre (mid|top|bot|side)$/.exec(trigger);
  if (tower) return (tower[1] === "perdemos" ? "Caiu nossa torre" : "Caiu a torre inimiga") + lanes[tower[2]] + ".";
  if (Object.hasOwn(objectives, trigger)) return objectives[trigger];
  const stolen = /^(roubamos|roubaram) (dragão|barão)$/.exec(trigger);
  if (stolen) return (stolen[1] === "roubamos" ? "Sua equipe roubou o " : "O adversário roubou o ") + stolen[2] + ".";
  const timer = /^(dragão|barão|arauto|vastilarvas) (em 1 minuto|em 30 segundos|em 10 segundos|nasceu agora)$/.exec(trigger);
  if (timer) {
    const plural = timer[1] === "vastilarvas";
    const name = plural ? "As vastilarvas" : "O " + timer[1];
    if (timer[2] === "nasceu agora") return name + (plural ? " já devem estar no mapa." : " já deve estar no mapa.");
    if (timer[2] === "em 10 segundos") return name + (plural ? " nascem em instantes." : " nasce em instantes.");
    return name + (plural ? " nascem em cerca de " : " nasce em cerca de ") + timer[2].slice(3) + ".";
  }
  if (trigger === "vitória") return "Vitória! Boa partida.";
  if (trigger === "derrota") return "Partida encerrada com derrota.";
  return "";
}

export function liveDecision(snapshot: GameSnapshot, triggers: string[]): CoachDecision {
  let message = "";
  let priority: string | null = null;
  for (const trigger of triggers) {
    message = describeLive(trigger, snapshot);
    if (message) { priority = trigger; break; }
  }
  return {
    priority, message, shouldSpeak: Boolean(message), reason: "aviso local",
    prompt: "", rawModelMessage: "", fallbackUsed: false, skippedLlm: true,
    llmError: null, llmMs: 0, llmTokens: null,
  };
}
