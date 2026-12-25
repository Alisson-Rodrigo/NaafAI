import type { ItemCatalog } from "../ddragon";
import type { GameEvent, GameSnapshot, SnapshotPlayer } from "../types";
import { roleLabels, roleOf } from "../../shared/history";
import type {
  BuildHistorySummary,
  ItemSuggestion,
  JunglerStatus,
  LaneMatchupStatus,
  PowerVerdict,
  TacticalFeedEntry,
  TacticalSnapshot,
  TeamGoldStatus,
} from "../../shared/tactics";

export type Archetype = "adc" | "mage" | "assassin" | "bruiser" | "tank" | "support";

const ARCHETYPE_LABELS: Record<Archetype, string> = {
  adc: "Atirador (AD)",
  mage: "Mago (AP)",
  assassin: "Assassino",
  bruiser: "Lutador",
  tank: "Tanque",
  support: "Suporte",
};

const HEAL_CHAMPS = new Set([
  "Aatrox", "Briar", "Darius", "DrMundo", "Dr. Mundo", "Fiddlesticks", "Illaoi",
  "Kayn", "Nami", "Olaf", "Samira", "Senna", "Sona", "Soraka", "Swain", "Sylas",
  "Vladimir", "Volibear", "Warwick", "Yuumi", "Zac", "Maokai", "Trundle", "Fiora",
]);
const TANK_CHAMPS = new Set([
  "Alistar", "Amumu", "Braum", "Cho'Gath", "Chogath", "DrMundo", "Dr. Mundo", "Galio",
  "K'Sante", "KSante", "Leona", "Malphite", "Maokai", "Nautilus", "Ornn", "Poppy",
  "Rammus", "Rell", "Sejuani", "Shen", "Sion", "Skarner", "Tahm Kench", "TahmKench",
  "Taric", "Thresh", "Zac", "Mundo",
]);
const SHIELD_CHAMPS = new Set([
  "Ivern", "Janna", "Karma", "Lee Sin", "LeeSin", "Lulu", "Mordekaiser", "Nautilus",
  "Orianna", "Riven", "Seraphine", "Sett", "Shen", "Sona", "Tahm Kench", "TahmKench",
  "Urgot", "Yuumi", "Ambessa",
]);
const BURST_CHAMPS = new Set([
  "Akali", "Diana", "Ekko", "Evelynn", "Fizz", "Kassadin", "Katarina", "Kha'Zix",
  "Khazix", "LeBlanc", "Leblanc", "Naafiri", "Nocturne", "Qiyana", "Rengar", "Shaco",
  "Syndra", "Talon", "Vex", "Zed", "Zoe",
]);
const AP_CHAMPS = new Set([
  "Ahri", "Akali", "Anivia", "Annie", "Aurelion Sol", "Aurora", "Azir", "Brand",
  "Cassiopeia", "Diana", "Ekko", "Evelynn", "Fiddlesticks", "Fizz", "Gwen", "Heimerdinger",
  "Hwei", "Karthus", "Kassadin", "Katarina", "Kennen", "LeBlanc", "Lillia", "Lissandra",
  "Lux", "Malzahar", "Mel", "Mordekaiser", "Morgana", "Neeko", "Nidalee", "Orianna",
  "Rumble", "Ryze", "Seraphine", "Shyvana", "Swain", "Sylas", "Syndra", "Taliyah",
  "Teemo", "Twisted Fate", "Veigar", "Vel'Koz", "Vex", "Viktor", "Vladimir", "Xerath",
  "Ziggs", "Zoe", "Zyra",
]);
const AD_CHAMPS = new Set([
  "Aatrox", "Aphelios", "Ashe", "Briar", "Caitlyn", "Camille", "Corki", "Darius",
  "Draven", "Ezreal", "Fiora", "Gangplank", "Garen", "Gnar", "Graves", "Hecarim",
  "Illaoi", "Irelia", "Jhin", "Jinx", "Kai'Sa", "Kalista", "Kayn", "Kha'Zix",
  "Kindred", "Kled", "Lee Sin", "Lucian", "Master Yi", "Miss Fortune", "Naafiri",
  "Nasus", "Nilah", "Nocturne", "Olaf", "Pantheon", "Pyke", "Qiyana", "Quinn",
  "Rek'Sai", "Renekton", "Rengar", "Riven", "Samira", "Senna", "Sett", "Sivir",
  "Smolder", "Talon", "Tristana", "Trundle", "Tryndamere", "Twitch", "Urgot",
  "Varus", "Vayne", "Vi", "Viego", "Xayah", "Xin Zhao", "Yasuo", "Yone", "Yorick",
  "Zed", "Zeri",
]);

const SKIP_ITEM_TAGS = new Set(["Trinket", "Consumable"]);
const LANE_NAMES: Record<string, string> = {
  TOP: "no top",
  MIDDLE: "no mid",
  BOTTOM: "no bot",
  UTILITY: "no bot",
};

interface CounterCandidate {
  id: string;
  fallbackName: string;
  fallbackPrice: number;
  reason: string;
}

const COUNTER_ITEMS: Record<Archetype, Record<string, CounterCandidate[]>> = {
  adc: {
    healing: [
      { id: "3123", fallbackName: "Chamado do Carrasco", fallbackPrice: 800, reason: "corta-cura barato" },
      { id: "3033", fallbackName: "Lembrete Mortal", fallbackPrice: 3200, reason: "corta-cura e penetração" },
    ],
    tanks: [{ id: "3036", fallbackName: "Lembranças do Lorde Dominik", fallbackPrice: 3000, reason: "penetração contra tanques" }],
    heavyAp: [{ id: "3156", fallbackName: "Mandíbula de Malmortius", fallbackPrice: 3100, reason: "escudo contra AP" }],
    heavyAd: [{ id: "3026", fallbackName: "Anjo Guardião", fallbackPrice: 3200, reason: "armadura e sobrevida" }],
    burst: [{ id: "3026", fallbackName: "Anjo Guardião", fallbackPrice: 3200, reason: "proteção contra burst" }],
    cc: [{ id: "3140", fallbackName: "Bandana de Mercúrio", fallbackPrice: 1300, reason: "remover controle de grupo" }],
    shields: [{ id: "6695", fallbackName: "Presa da Serpente", fallbackPrice: 2500, reason: "quebrar escudos" }],
    core: [
      { id: "3006", fallbackName: "Grevas do Berserker", fallbackPrice: 1100, reason: "mobilidade e velocidade de ataque" },
      { id: "3031", fallbackName: "Gume do Infinito", fallbackPrice: 3450, reason: "pico de dano crítico" },
      { id: "3072", fallbackName: "Sedenta por Sangue", fallbackPrice: 3400, reason: "dano e sustentação" },
    ],
  },
  mage: {
    healing: [
      { id: "3916", fallbackName: "Orbe do Oblívio", fallbackPrice: 800, reason: "corta-cura barato" },
      { id: "3165", fallbackName: "Morellonomicon", fallbackPrice: 2850, reason: "corta-cura AP" },
    ],
    tanks: [
      { id: "6653", fallbackName: "Tormento de Liandry", fallbackPrice: 3000, reason: "dano por vida contra tanques" },
      { id: "3135", fallbackName: "Cajado do Vazio", fallbackPrice: 3000, reason: "penetração mágica" },
    ],
    heavyAp: [{ id: "3102", fallbackName: "Véu da Banshee", fallbackPrice: 3000, reason: "resistência mágica e escudo" }],
    heavyAd: [{ id: "3157", fallbackName: "Ampulheta de Zhonya", fallbackPrice: 3250, reason: "armadura e estase" }],
    burst: [{ id: "3157", fallbackName: "Ampulheta de Zhonya", fallbackPrice: 3250, reason: "sobreviver ao burst" }],
    cc: [{ id: "3111", fallbackName: "Passos de Mercúrio", fallbackPrice: 1300, reason: "tenacidade contra CC" }],
    shields: [{ id: "3135", fallbackName: "Cajado do Vazio", fallbackPrice: 3000, reason: "atravessar resistência" }],
    core: [
      { id: "3020", fallbackName: "Sapatos do Feiticeiro", fallbackPrice: 1100, reason: "penetração mágica inicial" },
      { id: "3089", fallbackName: "Capuz da Morte de Rabadon", fallbackPrice: 3500, reason: "pico de poder de habilidade" },
    ],
  },
  assassin: {
    healing: [
      { id: "3123", fallbackName: "Chamado do Carrasco", fallbackPrice: 800, reason: "corta-cura barato" },
      { id: "6609", fallbackName: "Serrespada Quimiopunk", fallbackPrice: 3100, reason: "corta-cura para AD" },
    ],
    tanks: [{ id: "3071", fallbackName: "Cutelo Negro", fallbackPrice: 3000, reason: "reduzir armadura" }],
    heavyAp: [{ id: "3156", fallbackName: "Mandíbula de Malmortius", fallbackPrice: 3100, reason: "sobreviver a dano mágico" }],
    heavyAd: [{ id: "3026", fallbackName: "Anjo Guardião", fallbackPrice: 3200, reason: "armadura e reviver" }],
    burst: [{ id: "3026", fallbackName: "Anjo Guardião", fallbackPrice: 3200, reason: "segurança no all-in" }],
    cc: [{ id: "3111", fallbackName: "Passos de Mercúrio", fallbackPrice: 1300, reason: "tenacidade contra CC" }],
    shields: [{ id: "6695", fallbackName: "Presa da Serpente", fallbackPrice: 2500, reason: "corta-escudo" }],
    core: [
      { id: "3142", fallbackName: "Lâmina Fantasma de Youmuu", fallbackPrice: 2800, reason: "letalidade e rotação" },
    ],
  },
  bruiser: {
    healing: [
      { id: "3123", fallbackName: "Chamado do Carrasco", fallbackPrice: 800, reason: "corta-cura barato" },
      { id: "6609", fallbackName: "Serrespada Quimiopunk", fallbackPrice: 3100, reason: "corta-cura com vida" },
    ],
    tanks: [
      { id: "3071", fallbackName: "Cutelo Negro", fallbackPrice: 3000, reason: "quebrar armadura" },
      { id: "3153", fallbackName: "Espada do Rei Destruído", fallbackPrice: 3200, reason: "dano por vida atual" },
    ],
    heavyAp: [
      { id: "3156", fallbackName: "Mandíbula de Malmortius", fallbackPrice: 3100, reason: "escudo anti-AP" },
      { id: "3065", fallbackName: "Semblante Espiritual", fallbackPrice: 2700, reason: "resistência mágica e cura" },
    ],
    heavyAd: [
      { id: "3047", fallbackName: "Botas Galvanizadas de Aço", fallbackPrice: 1200, reason: "reduzir dano de ataque básico" },
      { id: "3143", fallbackName: "Presságio de Randuin", fallbackPrice: 2700, reason: "armadura contra críticos" },
    ],
    burst: [{ id: "3053", fallbackName: "Sinal de Sterak", fallbackPrice: 3200, reason: "escudo contra burst" }],
    cc: [{ id: "3111", fallbackName: "Passos de Mercúrio", fallbackPrice: 1300, reason: "tenacidade contra CC" }],
    shields: [{ id: "6695", fallbackName: "Presa da Serpente", fallbackPrice: 2500, reason: "reduzir escudos" }],
    core: [
      { id: "3078", fallbackName: "Força da Trindade", fallbackPrice: 3333, reason: "pico de troca e mobilidade" },
      { id: "3053", fallbackName: "Sinal de Sterak", fallbackPrice: 3200, reason: "sobrevivência em lutas" },
    ],
  },
  tank: {
    healing: [
      { id: "3076", fallbackName: "Colete Espinhoso", fallbackPrice: 800, reason: "corta-cura barato" },
      { id: "3075", fallbackName: "Armadura de Espinhos", fallbackPrice: 2450, reason: "armadura e corta-cura" },
    ],
    tanks: [{ id: "3068", fallbackName: "Égide de Fogo Solar", fallbackPrice: 2700, reason: "dano contínuo e vida" }],
    heavyAp: [
      { id: "4401", fallbackName: "Força da Natureza", fallbackPrice: 2800, reason: "muita resistência mágica" },
      { id: "3065", fallbackName: "Semblante Espiritual", fallbackPrice: 2700, reason: "resistência mágica e cura" },
    ],
    heavyAd: [
      { id: "3047", fallbackName: "Botas Galvanizadas de Aço", fallbackPrice: 1200, reason: "mitigar ataques básicos" },
      { id: "3110", fallbackName: "Coração Congelado", fallbackPrice: 2500, reason: "reduzir velocidade de ataque" },
      { id: "3143", fallbackName: "Presságio de Randuin", fallbackPrice: 2700, reason: "armadura contra críticos" },
    ],
    burst: [{ id: "3190", fallbackName: "Medalhão dos Solari de Ferro", fallbackPrice: 2200, reason: "escudo para a luta" }],
    cc: [{ id: "3111", fallbackName: "Passos de Mercúrio", fallbackPrice: 1300, reason: "tenacidade contra CC" }],
    shields: [{ id: "3068", fallbackName: "Égide de Fogo Solar", fallbackPrice: 2700, reason: "pressão em lutas longas" }],
    core: [
      { id: "3083", fallbackName: "Armadura de Warmog", fallbackPrice: 3100, reason: "regeneração fora de luta" },
    ],
  },
  support: {
    healing: [{ id: "3916", fallbackName: "Orbe do Oblívio", fallbackPrice: 800, reason: "corta-cura para o time" }],
    tanks: [{ id: "3116", fallbackName: "Cetro de Cristal de Rylai", fallbackPrice: 2600, reason: "controle contínuo" }],
    heavyAp: [{ id: "3190", fallbackName: "Medalhão dos Solari de Ferro", fallbackPrice: 2200, reason: "escudo contra dano em área" }],
    heavyAd: [{ id: "3110", fallbackName: "Coração Congelado", fallbackPrice: 2500, reason: "reduzir DPS inimigo" }],
    burst: [{ id: "3190", fallbackName: "Medalhão dos Solari de Ferro", fallbackPrice: 2200, reason: "proteger aliados do burst" }],
    cc: [{ id: "3111", fallbackName: "Passos de Mercúrio", fallbackPrice: 1300, reason: "tenacidade" }],
    shields: [{ id: "3190", fallbackName: "Medalhão dos Solari de Ferro", fallbackPrice: 2200, reason: "sustentar trocas" }],
    core: [
      { id: "3158", fallbackName: "Botas Ionianas da Lucidez", fallbackPrice: 900, reason: "aceleração de habilidade" },
    ],
  },
};

function fmtGold(value: number): string {
  return Math.round(Math.abs(value)).toLocaleString("pt-BR");
}

function verdict(diff: number, threshold: number): PowerVerdict {
  if (diff >= threshold) return "ahead";
  if (diff <= -threshold) return "behind";
  return "even";
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function matchChamp(set: Set<string>, championName: string): boolean {
  if (set.has(championName)) return true;
  const key = normalizeName(championName);
  for (const name of set) {
    if (normalizeName(name) === key) return true;
  }
  return false;
}

export function isMajorItem(id: number, catalog?: ItemCatalog): boolean {
  if (!Number.isSafeInteger(id) || id <= 0) return false;
  const entry = catalog?.get(String(id));
  if (!entry) return id >= 2500;
  const tags = entry.tags ?? [];
  if (tags.some(tag => SKIP_ITEM_TAGS.has(tag))) return false;
  return (entry.gold?.total ?? 0) >= 2000;
}

export function hasBoots(items: { id: number }[], catalog?: ItemCatalog): boolean {
  return items.some(item => {
    const entry = catalog?.get(String(item.id));
    if (entry?.tags?.includes("Boots")) return true;
    return [3006, 3009, 3020, 3047, 3111, 3117, 3158].includes(item.id);
  });
}

function itemPrice(id: string, fallback: number, catalog?: ItemCatalog): number {
  const total = catalog?.get(id)?.gold?.total;
  return typeof total === "number" && total > 0 ? total : fallback;
}

function itemName(id: string, fallback: string, catalog?: ItemCatalog): string {
  return catalog?.get(id)?.name || fallback;
}

export function estimatePlayerGold(player: SnapshotPlayer, catalog?: ItemCatalog, exactCurrentGold?: number): number {
  let inventory = 0;
  for (const item of player.items ?? []) {
    const entry = catalog?.get(String(item.id));
    if (entry?.gold?.total) {
      inventory += entry.gold.total;
    } else if (item.id >= 2500) {
      inventory += 2900;
    } else if (item.id >= 1000) {
      inventory += 900;
    }
  }
  if (typeof exactCurrentGold === "number" && Number.isFinite(exactCurrentGold)) {
    return Math.round(inventory + Math.max(0, exactCurrentGold));
  }
  // Tab doesn't expose unspent gold of others; estimate conservatively from score & CS.
  const scoreEstimate = player.kills * 300 + player.assists * 150 + player.creepScore * 21;
  return Math.round(Math.max(inventory, scoreEstimate));
}

export function detectArchetype(champion: string, role: string, items: { id: number }[], catalog?: ItemCatalog): Archetype {
  let ap = 0;
  let ad = 0;
  let tank = 0;
  for (const item of items) {
    const tags = catalog?.get(String(item.id))?.tags ?? [];
    if (tags.includes("SpellDamage")) ap++;
    if (tags.includes("Damage") || tags.includes("CriticalStrike")) ad++;
    if (tags.includes("Armor") || tags.includes("SpellBlock") || tags.includes("Health")) tank++;
  }
  if (role === "UTILITY" && ad < 2) return "support";
  if (matchChamp(BURST_CHAMPS, champion) && ad >= ap && !matchChamp(AP_CHAMPS, champion)) return "assassin";
  if (matchChamp(TANK_CHAMPS, champion) || (tank >= 2 && ap === 0 && ad <= 1)) return "tank";
  if (role === "BOTTOM" && ap <= ad) return "adc";
  if (ap > ad || matchChamp(AP_CHAMPS, champion)) return "mage";
  if (role === "TOP" || role === "JUNGLE") return "bruiser";
  return ad > 0 ? "adc" : "bruiser";
}

export interface ThreatReport {
  tags: Set<string>;
  labels: string[];
  fed: SnapshotPlayer | null;
}

export function analyzeEnemyThreats(snapshot: GameSnapshot, catalog?: ItemCatalog): ThreatReport {
  const tags = new Set<string>();
  const labels: string[] = [];
  let apCount = 0;
  let adCount = 0;
  let tankCount = 0;
  let healCount = 0;
  let shieldCount = 0;
  let burstCount = 0;

  for (const enemy of snapshot.enemyPlayers) {
    if (matchChamp(AP_CHAMPS, enemy.championName)) apCount++;
    if (matchChamp(AD_CHAMPS, enemy.championName)) adCount++;
    if (matchChamp(TANK_CHAMPS, enemy.championName)) tankCount++;
    if (matchChamp(HEAL_CHAMPS, enemy.championName)) healCount++;
    if (matchChamp(SHIELD_CHAMPS, enemy.championName)) shieldCount++;
    if (matchChamp(BURST_CHAMPS, enemy.championName)) burstCount++;

    const itemTags = enemy.items.flatMap(i => catalog?.get(String(i.id))?.tags ?? []);
    if (itemTags.includes("LifeSteal") || itemTags.includes("HealthRegen")) healCount += 0.5;
    if (itemTags.filter(t => t === "Armor" || t === "Health").length >= 3) tankCount += 0.7;
  }

  if (healCount >= 2) { tags.add("healing"); labels.push("Cura pesada"); }
  if (tankCount >= 2) { tags.add("tanks"); labels.push("Tanques / HP"); }
  if (apCount >= 3) { tags.add("heavyAp"); labels.push("Muito AP"); }
  if (adCount >= 3) { tags.add("heavyAd"); labels.push("Muito AD"); }
  if (shieldCount >= 2) { tags.add("shields"); labels.push("Escudos"); }
  if (burstCount >= 2) { tags.add("burst"); labels.push("Burst / Assassinos"); }

  const fed = [...snapshot.enemyPlayers]
    .filter(p => p.kills >= 4 && p.kills - p.deaths >= 2)
    .sort((a, b) => (b.kills - b.deaths) - (a.kills - a.deaths))[0] ?? null;
  if (fed) labels.push(`Fed: ${fed.championName}`);

  return { tags, labels, fed };
}

function eventLocation(event: GameEvent, snapshot: GameSnapshot, lookup: Map<string, SnapshotPlayer>): string | null {
  const name = event.EventName ?? "";
  if (name === "DragonKill") return "no dragão";
  if (name === "HeraldKill" || name === "RiftHeraldKill") return "no arauto";
  if (name === "BaronKill") return "no barão";
  if (name === "HordeKill" || name === "VoidGrubKill") return "nas vastilarvas";
  if (name === "TurretKilled") {
    const turret = String(event.TurretKilled ?? "").toUpperCase();
    if (turret.includes("_L1_") || turret.includes("_MID")) return "na torre do mid";
    if (turret.includes("_L2_") || turret.includes("_TOP")) return "na torre do top";
    if (turret.includes("_L0_") || turret.includes("_BOT")) return "na torre do bot";
    return "em uma torre";
  }
  if (name === "ChampionKill") {
    const victim = typeof event.VictimName === "string" ? lookup.get(event.VictimName) : undefined;
    const killer = typeof event.KillerName === "string" ? lookup.get(event.KillerName) : undefined;
    const lanePlayer = victim && victim.position !== "JUNGLE" ? victim : killer && killer.position !== "JUNGLE" ? killer : undefined;
    return (lanePlayer && LANE_NAMES[lanePlayer.position]) || "em uma rota";
  }
  return null;
}

function buildSuggestions(
  archetype: Archetype,
  ownedItems: { id: number }[],
  threats: ThreatReport,
  history: BuildHistorySummary,
  gold: number,
  catalog?: ItemCatalog,
): ItemSuggestion[] {
  const ownedIds = new Set(ownedItems.map(i => String(i.id)));
  const bootsDone = hasBoots(ownedItems, catalog);
  const picks: ItemSuggestion[] = [];
  const added = new Set<string>();

  const push = (id: string, fallbackName: string, fallbackPrice: number, reason: string, source: ItemSuggestion["source"]) => {
    if (added.has(id) || ownedIds.has(id)) return;
    if (bootsDone && [3006, 3009, 3020, 3047, 3111, 3117, 3158].includes(Number(id))) return;
    const price = itemPrice(id, fallbackPrice, catalog);
    added.add(id);
    picks.push({
      id,
      name: itemName(id, fallbackName, catalog),
      price,
      reason,
      source,
      affordable: gold >= price,
      missingGold: Math.max(0, price - gold),
    });
  };

  // 1) Situational counters for the enemy comp visible in Tab.
  const bank = COUNTER_ITEMS[archetype];
  const threatOrder = ["healing", "tanks", "heavyAp", "heavyAd", "burst", "shields"];
  for (const key of threatOrder) {
    if (!threats.tags.has(key)) continue;
    for (const candidate of bank[key] ?? []) {
      push(candidate.id, candidate.fallbackName, candidate.fallbackPrice, candidate.reason, "counter");
      if (picks.length >= 2) break;
    }
    if (picks.length >= 2) break;
  }

  // 2) Player's own recent winning/frequent items for this champion and role.
  for (const item of history.items) {
    const id = String(item.id);
    const label = history.scope === "role"
      ? `usado em ${item.games} ${item.games === 1 ? "jogo" : "jogos"} nessa rota`
      : `usado em ${item.games} ${item.games === 1 ? "jogo" : "jogos"} com o campeão`;
    push(id, item.name, 3000, label, "history");
    if (picks.length >= 3) break;
  }

  // 3) Class core fallbacks if we still need suggestions.
  for (const candidate of bank.core) {
    push(candidate.id, candidate.fallbackName, candidate.fallbackPrice, candidate.reason, "core");
    if (picks.length >= 3) break;
  }

  return picks.slice(0, 3);
}

function summarizeBaseAdvice(gold: number, suggestions: ItemSuggestion[]): string {
  if (!suggestions.length) return "Sem sugestão de compra pendente.";
  const affordable = suggestions.find(s => s.affordable);
  if (affordable) {
    return `Com ${fmtGold(gold)} de ouro, dá para comprar ${affordable.name} (${affordable.reason}).`;
  }
  const next = suggestions[0];
  return `Faltam ${fmtGold(next.missingGold)} de ouro para ${next.name} (${next.reason}).`;
}

export interface TacticalVoiceAlert {
  key: string;
  kind: TacticalFeedEntry["kind"];
  text: string;
  cooldown: number;
}

export interface TacticalEvaluation {
  state: TacticalSnapshot;
  voiceAlerts: TacticalVoiceAlert[];
}

export class TacticalCoach {
  private lastLaneVerdict: PowerVerdict | null = null;
  private lastLaneAlertAt = -Infinity;
  private lastTeamVerdict: PowerVerdict | null = null;
  private lastTeamAlertAt = -Infinity;
  private lastBuyAlertAt = -Infinity;
  private lastBuyKey = "";
  private lastJungler: JunglerStatus | null = null;
  private lastJunglerAlertAt = -Infinity;
  private lastJunglerKey = "";
  private lastFedChampion = "";
  private lastHealingAlertDone = false;
  private wasDead = false;
  private feed: TacticalFeedEntry[] = [];

  private record(entry: TacticalFeedEntry) {
    this.feed = [entry, ...this.feed.filter(item => item.text !== entry.text)].slice(0, 4);
  }

  evaluate(
    snapshot: GameSnapshot,
    options: {
      newEvents?: GameEvent[];
      catalog?: ItemCatalog;
      history?: BuildHistorySummary;
      goldThreshold?: number;
      jungleTimingHint?: string;
    } = {},
  ): TacticalEvaluation {
    const {
      newEvents = [],
      catalog,
      history = { scope: "none", games: 0, items: [] },
      goldThreshold = 1500,
      jungleTimingHint,
    } = options;
    const voiceAlerts: TacticalVoiceAlert[] = [];
    const lookup = new Map<string, SnapshotPlayer>();
    for (const player of [...snapshot.alliedPlayers, ...snapshot.enemyPlayers]) {
      lookup.set(player.summonerName, player);
      lookup.set(player.championName, player);
    }

    const me = snapshot.alliedPlayers.find(p => p.summonerName === snapshot.activePlayerName)
      ?? snapshot.alliedPlayers.find(p => p.championName === snapshot.activePlayerChampion);
    const role = roleOf(snapshot.activePlayerPosition || me?.position);
    const ownItems = me?.items ?? [];
    const archetype = detectArchetype(snapshot.activePlayerChampion, role, ownItems, catalog);

    // 1) Gold & power comparison vs lane opponent and enemy team
    const yourGold = me
      ? estimatePlayerGold(me, catalog, snapshot.activePlayerGold)
      : Math.round(snapshot.activePlayerGold);
    const opponent = role !== "UNKNOWN"
      ? snapshot.enemyPlayers.find(p => roleOf(p.position) === role)
      : undefined;
    let laneMatchup: LaneMatchupStatus | null = null;
    if (opponent) {
      const opponentGold = estimatePlayerGold(opponent, catalog);
      const goldDiff = yourGold - opponentGold;
      const levelDiff = snapshot.activePlayerLevel - opponent.level;
      const yourItems = ownItems.filter(i => isMajorItem(i.id, catalog)).length;
      const opponentItems = opponent.items.filter(i => isMajorItem(i.id, catalog)).length;
      const v = verdict(goldDiff + levelDiff * 250 + (yourItems - opponentItems) * 400, 800);
      laneMatchup = {
        opponent: opponent.championName,
        yourGold,
        opponentGold,
        goldDiff,
        yourLevel: snapshot.activePlayerLevel,
        opponentLevel: opponent.level,
        levelDiff,
        yourItems,
        opponentItems,
        verdict: v,
      };

      const changed = this.lastLaneVerdict !== null && this.lastLaneVerdict !== v;
      const firstSignificant = this.lastLaneVerdict === null && snapshot.gameTime >= 180 && v !== "even";
      if ((changed || firstSignificant || (v !== "even" && snapshot.gameTime - this.lastLaneAlertAt >= 180)) &&
          snapshot.gameTime - this.lastLaneAlertAt >= 60) {
        if (v === "ahead") {
          const text = `Você está mais forte que ${opponent.championName}: cerca de ${fmtGold(Math.max(0, goldDiff))} de ouro à frente.`;
          voiceAlerts.push({ key: "power:lane:ahead", kind: "power", text, cooldown: 90 });
          this.record({ kind: "power", text, gameTime: snapshot.gameTime });
        } else if (v === "behind") {
          const text = `Cuidado: ${opponent.championName} está mais forte, cerca de ${fmtGold(Math.max(0, -goldDiff))} de ouro à frente. Jogue recuado.`;
          voiceAlerts.push({ key: "power:lane:behind", kind: "power", text, cooldown: 90 });
          this.record({ kind: "power", text, gameTime: snapshot.gameTime });
        } else if (changed) {
          const text = `Você empatou em força com ${opponent.championName}.`;
          voiceAlerts.push({ key: "power:lane:even", kind: "power", text, cooldown: 90 });
          this.record({ kind: "power", text, gameTime: snapshot.gameTime });
        }
        this.lastLaneAlertAt = snapshot.gameTime;
      }
      this.lastLaneVerdict = v;
    }

    const allyGold = snapshot.alliedPlayers.reduce((sum, p) =>
      sum + estimatePlayerGold(p, catalog, p.summonerName === me?.summonerName ? snapshot.activePlayerGold : undefined), 0);
    const enemyGold = snapshot.enemyPlayers.reduce((sum, p) => sum + estimatePlayerGold(p, catalog), 0);
    const teamDiff = allyGold - enemyGold;
    const teamVerdict = verdict(teamDiff, 2000);
    const teamGold: TeamGoldStatus = { allyGold, enemyGold, goldDiff: teamDiff, verdict: teamVerdict };
    if (this.lastTeamVerdict !== null && this.lastTeamVerdict !== teamVerdict && teamVerdict !== "even" &&
        snapshot.gameTime - this.lastTeamAlertAt >= 150) {
      const text = teamVerdict === "ahead"
        ? `Seu time abriu vantagem de cerca de ${fmtGold(teamDiff)} de ouro.`
        : `O time inimigo abriu cerca de ${fmtGold(-teamDiff)} de ouro de vantagem.`;
      voiceAlerts.push({ key: "power:team", kind: "power", text, cooldown: 150 });
      this.record({ kind: "power", text, gameTime: snapshot.gameTime });
      this.lastTeamAlertAt = snapshot.gameTime;
    }
    this.lastTeamVerdict = teamVerdict;

    // 2) Enemy jungler sightings from official events
    const enemyJungler = snapshot.enemyPlayers.find(p => roleOf(p.position) === "JUNGLE");
    let jungler: JunglerStatus | null = this.lastJungler;
    if (enemyJungler) {
      if (!jungler || jungler.champion !== enemyJungler.championName) {
        jungler = {
          champion: enemyJungler.championName,
          status: "unknown",
          summary: "Ainda não apareceu em eventos.",
        };
      }
      for (const event of newEvents) {
        const assisters = Array.isArray(event.Assisters) ? (event.Assisters as unknown[]).map(String) : [];
        const killer = typeof event.KillerName === "string" ? event.KillerName : "";
        const victim = typeof event.VictimName === "string" ? event.VictimName : "";
        const isVictim = lookup.get(victim)?.championName === enemyJungler.championName;
        const isInvolved = killer && lookup.get(killer)?.championName === enemyJungler.championName
          || assisters.some(a => lookup.get(a)?.championName === enemyJungler.championName);
        if (!isVictim && !isInvolved) continue;
        if (isVictim) {
          const text = `Jungler inimigo, ${enemyJungler.championName}, morreu. Janela aberta para pressão e objetivos.`;
          jungler = {
            champion: enemyJungler.championName,
            status: "dead",
            lastSeenAt: snapshot.gameTime,
            summary: "Morreu em evento recente.",
          };
          const key = `jungler:dead:${Math.floor(snapshot.gameTime / 20)}`;
          if (key !== this.lastJunglerKey && snapshot.gameTime - this.lastJunglerAlertAt >= 15) {
            voiceAlerts.push({ key, kind: "jungler", text, cooldown: 15 });
            this.record({ kind: "jungler", text, gameTime: snapshot.gameTime });
            this.lastJunglerKey = key;
            this.lastJunglerAlertAt = snapshot.gameTime;
          }
          break;
        }
        const location = eventLocation(event, snapshot, lookup);
        if (location) {
          const sameLane = location === LANE_NAMES[role];
          const text = sameLane
            ? `Atenção! ${enemyJungler.championName} apareceu ${location}.`
            : `${enemyJungler.championName} apareceu ${location}. Janela mais segura na sua rota.`;
          jungler = {
            champion: enemyJungler.championName,
            status: "seen",
            location,
            lastSeenAt: snapshot.gameTime,
            summary: `Visto ${location}.`,
          };
          const key = `jungler:seen:${location}:${Math.floor(snapshot.gameTime / 20)}`;
          if (key !== this.lastJunglerKey && snapshot.gameTime - this.lastJunglerAlertAt >= 15) {
            voiceAlerts.push({ key, kind: "jungler", text, cooldown: 20 });
            this.record({ kind: "jungler", text, gameTime: snapshot.gameTime });
            this.lastJunglerKey = key;
            this.lastJunglerAlertAt = snapshot.gameTime;
          }
          break;
        }
      }
      if (jungleTimingHint && (!jungler.lastSeenAt || snapshot.gameTime - jungler.lastSeenAt >= 45)) {
        const cleanHint = jungleTimingHint.replace(/^gank timing:\s*/i, "");
        jungler = {
          ...jungler,
          status: "timing",
          summary: cleanHint.charAt(0).toUpperCase() + cleanHint.slice(1),
        };
        const key = `jungler:timing:${cleanHint}`;
        if (key !== this.lastJunglerKey) {
          voiceAlerts.push({ key, kind: "jungler", text: jungler.summary, cooldown: 60 });
          this.record({ kind: "jungler", text: jungler.summary, gameTime: snapshot.gameTime });
          this.lastJunglerKey = key;
          this.lastJunglerAlertAt = snapshot.gameTime;
        }
      }
      this.lastJungler = jungler;
    }

    // 3) Enemy threats & item suggestions
    const threats = analyzeEnemyThreats(snapshot, catalog);
    const recommended = buildSuggestions(archetype, ownItems, threats, history, snapshot.activePlayerGold, catalog);
    const baseAdvice = summarizeBaseAdvice(snapshot.activePlayerGold, recommended);

    const justDied = !this.wasDead && snapshot.activePlayerIsDead;
    this.wasDead = snapshot.activePlayerIsDead;
    const topPick = recommended.find(s => s.affordable) ?? recommended[0];
    if (topPick && (justDied || snapshot.activePlayerGold >= goldThreshold)) {
      const buyKey = `${topPick.id}:${topPick.affordable ? "now" : "save"}`;
      const cooled = snapshot.gameTime - this.lastBuyAlertAt >= 90;
      if ((justDied || cooled) && (buyKey !== this.lastBuyKey || snapshot.gameTime - this.lastBuyAlertAt >= 180)) {
        const text = topPick.affordable
          ? `Na base, compre ${topPick.name}: ${topPick.reason}.`
          : `Você está com ${fmtGold(snapshot.activePlayerGold)} de ouro. Faltam ${fmtGold(topPick.missingGold)} para ${topPick.name}.`;
        voiceAlerts.push({ key: `buy:${topPick.id}`, kind: "buy", text, cooldown: 90 });
        this.record({ kind: "buy", text, gameTime: snapshot.gameTime });
        this.lastBuyKey = buyKey;
        this.lastBuyAlertAt = snapshot.gameTime;
      }
    }

    if (threats.fed && threats.fed.championName !== this.lastFedChampion) {
      this.lastFedChampion = threats.fed.championName;
      const text = `Atenção: ${threats.fed.championName} está forte (${threats.fed.kills}/${threats.fed.deaths}). Evite duelo isolado.`;
      voiceAlerts.push({ key: `threat:fed:${threats.fed.championName}`, kind: "threat", text, cooldown: 120 });
      this.record({ kind: "threat", text, gameTime: snapshot.gameTime });
    } else if (threats.tags.has("healing") && !this.lastHealingAlertDone && snapshot.gameTime >= 360) {
      this.lastHealingAlertDone = true;
      const antiHeal = recommended.find(s => s.reason.includes("corta-cura"));
      if (antiHeal) {
        const text = `O time inimigo tem muita cura. Considere ${antiHeal.name}.`;
        voiceAlerts.push({ key: "threat:healing", kind: "threat", text, cooldown: 180 });
        this.record({ kind: "threat", text, gameTime: snapshot.gameTime });
      }
    }

    return {
      state: {
        archetypeLabel: ARCHETYPE_LABELS[archetype],
        roleLabel: roleLabels[role] ?? roleLabels.UNKNOWN,
        laneMatchup,
        teamGold,
        jungler,
        threats: threats.labels,
        recommended,
        baseAdvice,
        history,
        alerts: this.feed,
      },
      voiceAlerts,
    };
  }
}
