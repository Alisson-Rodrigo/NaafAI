import axios from "axios";

import { settings } from "./config";

export interface DDragonItem {
  name: string;
  tags?: string[];
  gold?: { total?: number };
  into?: string[];
  from?: string[];
}

export type ItemCatalog = Map<string, DDragonItem>;

let itemCatalogPromise: Promise<ItemCatalog> | undefined;

const FALLBACK_ITEMS = {
  "1001": { name: "Boots", tags: ["Boots"], gold: { total: 300 }, into: ["3006","3047","3111","3117","3158","3009","3020"] },
  "3006": { name: "Grevas do Berserker", tags: ["Boots","AttackSpeed"], gold: { total: 1100 }, into: [] },
  "3009": { name: "Botas da Rapidez", tags: ["Boots"], gold: { total: 1000 }, into: [] },
  "3020": { name: "Sapatos do Feiticeiro", tags: ["Boots"], gold: { total: 1100 }, into: [] },
  "3026": { name: "Anjo Guardião", tags: ["Damage","Armor"], gold: { total: 3200 }, into: [] },
  "3031": { name: "Gume do Infinito", tags: ["Damage","CriticalStrike"], gold: { total: 3450 }, into: [] },
  "3033": { name: "Lembrete Mortal", tags: ["Damage","ArmorPenetration","CriticalStrike"], gold: { total: 3200 }, into: [] },
  "3036": { name: "Lembranças do Lorde Dominik", tags: ["Damage","ArmorPenetration"], gold: { total: 3000 }, into: [] },
  "3046": { name: "Dançarina Fantasma", tags: ["AttackSpeed","CriticalStrike"], gold: { total: 2800 }, into: [] },
  "3047": { name: "Botas Galvanizadas de Aço", tags: ["Boots","Armor"], gold: { total: 1200 }, into: [] },
  "3053": { name: "Sinal de Sterak", tags: ["Damage","Health"], gold: { total: 3200 }, into: [] },
  "3065": { name: "Semblante Espiritual", tags: ["Health","SpellBlock","HealthRegen"], gold: { total: 2700 }, into: [] },
  "3068": { name: "Égide de Fogo Solar", tags: ["Health","Armor"], gold: { total: 2700 }, into: [] },
  "3071": { name: "Cutelo Negro", tags: ["Damage","Health"], gold: { total: 3000 }, into: [] },
  "3072": { name: "Sedenta por Sangue", tags: ["Damage","LifeSteal"], gold: { total: 3400 }, into: [] },
  "3074": { name: "Hidra Raivosa", tags: ["Damage","LifeSteal"], gold: { total: 3300 }, into: [] },
  "3075": { name: "Armadura de Espinhos", tags: ["Armor","Health"], gold: { total: 2450 }, into: [] },
  "3076": { name: "Colete Espinhoso", tags: ["Armor"], gold: { total: 800 }, into: ["3075"] },
  "3078": { name: "Força da Trindade", tags: ["Damage","AttackSpeed","Health"], gold: { total: 3333 }, into: [] },
  "3083": { name: "Armadura de Warmog", tags: ["Health","HealthRegen"], gold: { total: 3100 }, into: [] },
  "3085": { name: "Furacão de Runaan", tags: ["AttackSpeed","CriticalStrike"], gold: { total: 2650 }, into: [] },
  "3089": { name: "Capuz da Morte de Rabadon", tags: ["SpellDamage"], gold: { total: 3500 }, into: [] },
  "3100": { name: "Perdição de Lich", tags: ["SpellDamage"], gold: { total: 2900 }, into: [] },
  "3102": { name: "Véu da Banshee", tags: ["SpellDamage","SpellBlock"], gold: { total: 3000 }, into: [] },
  "3110": { name: "Coração Congelado", tags: ["Armor","Mana","CooldownReduction"], gold: { total: 2500 }, into: [] },
  "3111": { name: "Passos de Mercúrio", tags: ["Boots","SpellBlock"], gold: { total: 1300 }, into: [] },
  "3115": { name: "Dente de Na'Shor", tags: ["SpellDamage","AttackSpeed"], gold: { total: 2900 }, into: [] },
  "3116": { name: "Cetro de Cristal de Rylai", tags: ["SpellDamage","Health"], gold: { total: 2600 }, into: [] },
  "3117": { name: "Botas da Mobilidade", tags: ["Boots"], gold: { total: 1000 }, into: [] },
  "3123": { name: "Chamado do Carrasco", tags: ["Damage"], gold: { total: 800 }, into: ["3033","6609"] },
  "3135": { name: "Cajado do Vazio", tags: ["SpellDamage","MagicPenetration"], gold: { total: 3000 }, into: [] },
  "3139": { name: "Cimitarra Mercurial", tags: ["Damage","SpellBlock","LifeSteal"], gold: { total: 3200 }, into: [] },
  "3140": { name: "Bandana de Mercúrio", tags: ["SpellBlock"], gold: { total: 1300 }, into: ["3139"] },
  "3142": { name: "Lâmina Fantasma de Youmuu", tags: ["Damage","ArmorPenetration"], gold: { total: 2800 }, into: [] },
  "3143": { name: "Presságio de Randuin", tags: ["Health","Armor"], gold: { total: 2700 }, into: [] },
  "3153": { name: "Espada do Rei Destruído", tags: ["Damage","AttackSpeed","LifeSteal"], gold: { total: 3200 }, into: [] },
  "3156": { name: "Mandíbula de Malmortius", tags: ["Damage","SpellBlock"], gold: { total: 3100 }, into: [] },
  "3157": { name: "Ampulheta de Zhonya", tags: ["SpellDamage","Armor"], gold: { total: 3250 }, into: [] },
  "3158": { name: "Botas Ionianas da Lucidez", tags: ["Boots","CooldownReduction"], gold: { total: 900 }, into: [] },
  "3165": { name: "Morellonomicon", tags: ["SpellDamage","Health"], gold: { total: 2850 }, into: [] },
  "3181": { name: "Quebracascos", tags: ["Damage","Health"], gold: { total: 3000 }, into: [] },
  "3190": { name: "Medalhão dos Solari de Ferro", tags: ["Health","Armor","SpellBlock"], gold: { total: 2200 }, into: [] },
  "3193": { name: "Placa Gargolítica", tags: ["Armor","SpellBlock"], gold: { total: 3200 }, into: [] },
  "3916": { name: "Orbe do Oblívio", tags: ["SpellDamage"], gold: { total: 800 }, into: ["3165"] },
  "4401": { name: "Força da Natureza", tags: ["Health","SpellBlock"], gold: { total: 2800 }, into: [] },
  "6609": { name: "Serrespada Quimiopunk", tags: ["Damage","Health"], gold: { total: 3100 }, into: [] },
  "6653": { name: "Tormento de Liandry", tags: ["SpellDamage","Health"], gold: { total: 3000 }, into: [] },
  "6695": { name: "Presa da Serpente", tags: ["Damage","ArmorPenetration"], gold: { total: 2500 }, into: [] },
  "3364": { name: "Oracle Lens", tags: ["Trinket"], gold: { total: 0 }, into: [] },
  "3340": { name: "Stealth Ward", tags: ["Trinket"], gold: { total: 0 }, into: [] },
  "2031": { name: "Refillable Potion", tags: ["Consumable"], gold: { total: 150 }, into: [] },
  "2003": { name: "Health Potion", tags: ["Consumable"], gold: { total: 50 }, into: [] }
};

async function fetchLatestVersion(): Promise<string | undefined> {
  const response = await axios.get(settings.ddragonVersionsUrl, { timeout: 5000 });
  const versions = Array.isArray(response.data) ? response.data : [];
  return versions[0];
}

async function fetchItemCatalog(): Promise<ItemCatalog> {
  const version = await fetchLatestVersion();
  if (!version) {
    return new Map<string, DDragonItem>();
  }

  const response = await axios.get(
    `${settings.ddragonCdnUrl}/${version}/data/pt_BR/item.json`,
    { timeout: 5000 }
  );
  const items = (response.data?.data ?? {}) as Record<string, DDragonItem>;
  return new Map<string, DDragonItem>(Object.entries(items));
}

export async function getItemCatalog(): Promise<ItemCatalog> {
  if (!itemCatalogPromise) {
    itemCatalogPromise = fetchItemCatalog().catch((error) => {
      console.error("[DDragon] Falha ao buscar catalogo de itens, usando fallback:", error.message);
      return new Map<string, DDragonItem>(Object.entries(FALLBACK_ITEMS));
    });
  }

  return itemCatalogPromise;
}
