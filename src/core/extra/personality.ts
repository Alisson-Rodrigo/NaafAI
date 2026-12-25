import type { GameSnapshot } from "../types";
import { frequencies, type Personality } from "../../shared/personality";
import type { MessageMode } from "../../shared/types";
import { defaultGoals, roleOf, type GoalSettings } from "../../shared/history";
import { describeLive, isObjectiveKill, isObjectiveTimer } from "../live-alerts";

export function repetitionKey(trigger: string, category: string) {
  if (category === "generico") {
    if (trigger.startsWith("ace ")) return "placar:ace";
    if (trigger.startsWith("first blood ")) return "placar:firstBlood";
    return "placar:" + trigger;
  }
  if (category === "objetivo") {
    if (isObjectiveTimer(trigger)) return "previsão:" + trigger.split(" ")[0];
    if (isObjectiveKill(trigger)) return "captura:" + trigger;
  }
  return category;
}

export function paceComment(snapshot: GameSnapshot, goals: GoalSettings): string {
  const cs = snapshot.activePlayerCs ?? 0;
  if (snapshot.gameTime < 180 || !cs) return "";
  const target = goals[roleOf(snapshot.activePlayerPosition)] ?? defaultGoals;
  const rate = cs * 60 / snapshot.gameTime;
  const current = rate.toFixed(1).replace(".", ",").replace(/,0$/, "");
  return rate >= target.minCsPerMin
    ? "Meta de tropas em dia! Média de " + current + " por minuto."
    : "São " + cs + " tropas. Sua meta é " + target.minCsPerMin.toLocaleString("pt-BR") + " por minuto.";
}

// Short, factual observations for quiet moments. Never include a name or raw event text.
export function observations(snapshot: GameSnapshot, profile: Personality, goals: GoalSettings) {
  const [kills, deaths, assists] = snapshot.activePlayerKda.split("/").map(Number);
  const fun = profile.style === "fun";
  const options: string[] = [];
  const total = kills + assists;
  if (total > 1) options.push(fun ? "Teve dedo seu em " + total + " abates!" : "Você participou de " + total + " abates.");
  if (assists >= 3 && assists > kills) options.push(fun ? "Direção de elenco impecável! " + assists + " assistências." : assists + " assistências até aqui.");
  if (!deaths && snapshot.gameTime >= 180) options.push(fun ? "A fonte tá com saudade. Nenhuma morte até agora!" : "Até aqui, nenhuma morte.");
  if (deaths > 0 && deaths <= (goals[roleOf(snapshot.activePlayerPosition)] ?? defaultGoals).maxDeaths)
    options.push("Você segue dentro da sua meta de mortes.");
  const farm = paceComment(snapshot, goals);
  if (farm) options.push(farm);
  const delta = (snapshot.activePlayerCs ?? 0) - (snapshot.csOneMinuteAgo ?? Infinity);
  if (delta >= 2) options.push("Você conseguiu " + delta + " tropas no último minuto.");
  if (snapshot.activePlayerLevel > 0) options.push("Você está no nível " + snapshot.activePlayerLevel + ".");
  return options;
}

const asides = [
  "Fofoca do dia. A loja não paga juros pelo ouro guardado.",
  "Dica de treino. Depois do jogo, compare seu farm aos dez minutos.",
  "O minimapa é pequeno, mas vive cheio de assunto.",
  "Dica rápida. Uma assistência também conta como participação em abate.",
  "A tropa de canhão pediu um minuto de silêncio pelos últimos golpes perdidos.",
  "Dica de revisão. Vale assistir aos segundos antes da primeira morte.",
  "A fonte me contou que o caminho de volta parece maior a cada partida.",
  "Dica de treino. Compare partidas na mesma função pra acompanhar sua evolução.",
];

export class LivePersonality {
  private cursor = new Map<string, number>();
  private lastAside: number | null = null;
  private lastCombat = 0;
  private lastPace = 0;
  private lastGold = -1;
  private lastGoldAt = 0;
  private lastLine = "";
  private killsSinceDeath = 0;
  private burst = 0;
  private assisted = false;

  observe(snapshot: GameSnapshot, previousKda?: string) {
    if (this.lastAside === null) {
      this.lastAside = snapshot.gameTime > 60 ? snapshot.gameTime : 0;
    }
    const [kills, deaths, assists] = snapshot.activePlayerKda.split("/").map(Number);
    const [before, losses, help] = (previousKda ?? snapshot.activePlayerKda).split("/").map(Number);
    if (deaths !== losses || kills < before) this.killsSinceDeath = 0;
    if (previousKda && previousKda !== snapshot.activePlayerKda) {
      this.lastCombat = snapshot.gameTime;
      this.burst = Math.max(0, kills - before);
      this.assisted = assists > help;
      if (losses === deaths) this.killsSinceDeath += this.burst;
    }
    if (snapshot.activePlayerGold < this.lastGold) this.lastGold = -1;
  }

  canMentionGold(snapshot: GameSnapshot) {
    return Math.floor(snapshot.activePlayerGold) !== this.lastGold &&
      (this.lastGold < 0 || snapshot.activePlayerGold - this.lastGold >= 250 || snapshot.gameTime - this.lastGoldAt >= 180);
  }

  canChat(time: number, lastSpeech: number, profile: Personality) {
    const lastAside = this.lastAside ?? 0;
    return profile.style === "fun" && profile.gossip && time - lastAside >= frequencies[profile.frequency].chatter &&
      time - this.lastCombat >= 20 && time - lastSpeech >= 15;
  }

  private rotate(key: string, choices: string[]) {
    let index = (this.cursor.get(key) ?? 0) % choices.length;
    if (choices[index] === this.lastLine && choices.length > 1) index = (index + 1) % choices.length;
    this.cursor.set(key, index + 1);
    this.lastLine = choices[index];
    return this.lastLine;
  }

  line(trigger: string, snapshot: GameSnapshot, profile: Personality, tone: MessageMode, goals: GoalSettings, fallback?: string) {
    const base = fallback ?? describeLive(trigger, snapshot);
    const fun = profile.style === "fun";
    const [kills, deaths, assists] = snapshot.activePlayerKda.split("/").map(Number);
    const time = snapshot.gameTime;
    const gold = Math.floor(snapshot.activePlayerGold);
    const level = snapshot.activePlayerLevel;
    const choose = (lines: string[]) => this.rotate(profile.style + trigger, lines);
    if (trigger === "conversa") {
      this.lastAside = time;
      return this.rotate("conversa", asides);
    }
    if (trigger === "início") {
      if (!fun) return tone === "serio" ? base : "Partida iniciada. Foco nos objetivos e no placar.";
      return tone === "serio" ? "Bora! Hoje eu fico de olho no placar com você." : "Partida na tela! Bora pra cima.";
    }
    if (trigger === "abate pessoal") {
      if (this.burst > 1) return (fun ? "Que sequência! " : "") + this.burst + " abates nessa troca!";
      if (this.assisted) return fun ? "Fez o seu e ainda ajudou! Abate e assistência." : "Abate e assistência na mesma troca.";
      if (this.killsSinceDeath >= 3 && this.killsSinceDeath % 3 === 0 && !snapshot.activePlayerIsDead)
        return (fun ? "Tá voando! " : "") + this.killsSinceDeath + " abates seguidos sem morrer.";
      if (kills === 1) return fun ? "Saiu o primeiro! O placar é todo seu." : "Primeiro abate!";
      if (fun) return choose([
        "Mais um pra conta! Já são " + kills + " abates.",
        "Pode atualizar a estatística. " + kills + " abates pra você!",
        deaths ? "Boa! " + kills + " abates no placar." : "Sem passar pela fonte! " + kills + " abates e nenhuma morte.",
      ]);
      return choose([kills + " abates" + (deaths ? "." : " e nenhuma morte."), "Abate confirmado. Total de " + kills + "."]);
    }
    if (trigger === "assistência pessoal") {
      if (fun) return choose(["Essa também teve sua assinatura! " + (kills + assists) + " participações.",
        "O abate foi em equipe. A assistência é sua!", "Tá distribuindo presentes! Mais uma assistência."]);
      return choose([base, assists === 1 ? "Primeira assistência!" : assists + " assistências.", "Mais uma participação em abate."]);
    }
    if (trigger === "morte pessoal" || trigger.startsWith("você morreu") || trigger.startsWith("cuidado com ")) {
      if (!fun) return base;
      const seconds = Math.ceil(snapshot.activePlayerRespawnTimer);
      const back = snapshot.activePlayerIsDead && seconds > 3 ? " Volta em cerca de " + seconds + " segundos." : "";
      return choose(["Respira, acontece." + back, "Essa foi por pouco? Já já tem outra." + back, "Pausa na fonte." + back]);
    }
    if (trigger === "retorno pessoal") return choose(fun
      ? ["Olha quem voltou! Nível " + level + ".", "De volta ao palco!", "A fonte liberou você!"]
      : [base, "De volta. Nível " + level + "."]);
    if (trigger === "ouro parado alto") {
      this.lastGold = gold;
      this.lastGoldAt = time;
      return choose(fun ? ["O cofrinho tá cheio. " + gold + " de ouro!", "A loja mandou lembranças. " + gold + " de ouro."]
        : [base, "Saldo de " + gold + " de ouro."]);
    }
    if (trigger === "lembrete de mapa" || trigger === "cs alerta") {
      const pace = paceComment(snapshot, goals);
      if (pace && time - this.lastPace >= 150) {
        this.lastPace = time;
        return this.rotate("meta", [pace, base]);
      }
      const gained = (snapshot.activePlayerCs ?? 0) - (snapshot.csOneMinuteAgo ?? Infinity);
      if (gained >= 2) return choose([base, "Mais " + gained + " tropas no último minuto."]);
      if (time < 120) return choose([base, "Como anda a visão no mapa?"]);
    }
    if (trigger === "ult disponível" || trigger.startsWith("level up chave:")) {
      if (fun) return choose(["Subiu! Nível " + level + " na conta.", "Olha o progresso! Nível " + level + "."]);
      return choose([base, "Nível " + level + "."]);
    }
    if (fun && trigger.startsWith("item fechado:")) return "Compra de respeito! " + base;
    if (fun && trigger === "vitória") return "Vitória! Essa vai pro mural.";
    if (fun && trigger === "derrota") return "Dessa vez não deu. A gente revê com calma.";
    if (fun && trigger.startsWith("caiu torre ")) return "Foi pro chão! " + base;
    if (fun && isObjectiveKill(trigger)) return choose([base, "Atualização do rio! " + base]);
    return base;
  }
}
