import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { ItemCatalog } from "../../core/ddragon";
import { roleOf } from "../../shared/history";
import type { BuildHistorySummary } from "../../shared/tactics";

interface RawPlayer {
  summonerName?: string;
  riotId?: string;
  championName?: string;
  position?: string;
  items?: { itemID?: number; displayName?: string }[];
}

interface RawFrame {
  sessionId?: string;
  gameData?: { gameMode?: string };
  activePlayer?: { summonerName?: string; riotId?: string };
  allPlayers?: RawPlayer[];
  events?: { Events?: { EventName?: string; Result?: string }[] };
}

interface SessionBuild {
  championKey: string;
  role: string;
  training: boolean;
  won: boolean | null;
  items: { id: number; name: string }[];
}

const MAX_FILES = 40;
const SKIP_TAGS = new Set(["Trinket", "Consumable"]);
const championKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

function isMajorBuildItem(id: number, catalog?: ItemCatalog): boolean {
  if (!Number.isSafeInteger(id) || id <= 0) return false;
  const entry = catalog?.get(String(id));
  if (!entry) return id >= 2500;
  const tags = entry.tags ?? [];
  if (tags.some(tag => SKIP_TAGS.has(tag))) return false;
  return (entry.gold?.total ?? 0) >= 1800 || (tags.includes("Boots") && (entry.gold?.total ?? 0) >= 900);
}

function parseLastFrame(text: string): RawFrame | null {
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line) as { snapshot?: RawFrame } & RawFrame;
      return parsed.snapshot ?? parsed;
    } catch {
      continue;
    }
  }
  return null;
}

function extractBuild(frame: RawFrame, catalog?: ItemCatalog): SessionBuild | null {
  const players = frame.allPlayers;
  if (!Array.isArray(players) || !players.length) return null;
  const activeName = frame.activePlayer?.riotId || frame.activePlayer?.summonerName;
  const me = players.find(p =>
    (activeName && (p.riotId === activeName || p.summonerName === activeName)),
  );
  if (!me?.championName || !Array.isArray(me.items)) return null;
  const seen = new Set<number>();
  const items: { id: number; name: string }[] = [];
  for (const item of me.items) {
    const id = Number(item?.itemID);
    if (seen.has(id) || !isMajorBuildItem(id, catalog)) continue;
    seen.add(id);
    const localized = catalog?.get(String(id))?.name;
    items.push({ id, name: localized || item.displayName || `Item ${id}` });
  }
  if (!items.length) return null;
  const end = frame.events?.Events?.find(e => e?.EventName === "GameEnd");
  const won = end?.Result === "Win" ? true : end?.Result === "Lose" ? false : null;
  return {
    championKey: championKey(me.championName),
    role: roleOf(me.position),
    training: frame.gameData?.gameMode === "PRACTICETOOL",
    won,
    items,
  };
}

export async function loadBuildHistory(
  gameDir: string,
  champion: string,
  role: string,
  catalog?: ItemCatalog,
): Promise<BuildHistorySummary> {
  const empty: BuildHistorySummary = { scope: "none", games: 0, items: [] };
  const targetChampion = championKey(champion);
  if (!targetChampion) return empty;
  const targetRole = roleOf(role);

  let files: string[];
  try {
    files = (await readdir(gameDir)).filter(f => f.endsWith(".jsonl")).sort().reverse().slice(0, MAX_FILES);
  } catch {
    return empty;
  }

  let savedResults = new Map<string, { won: boolean; role: string }>();
  try {
    const raw = JSON.parse(await readFile(path.join(gameDir, "match-results.json"), "utf8"));
    if (Array.isArray(raw)) {
      for (const row of raw) {
        if (typeof row?.sessionId === "string" && typeof row?.won === "boolean") {
          savedResults.set(row.sessionId, { won: row.won, role: roleOf(row.role) });
        }
      }
    }
  } catch {
    // Optional confirmation file may not exist yet.
  }

  const builds: SessionBuild[] = [];
  for (const file of files) {
    try {
      const content = await readFile(path.join(gameDir, file), "utf8");
      const frame = parseLastFrame(content);
      if (!frame) continue;
      const build = extractBuild(frame, catalog);
      if (!build || build.championKey !== targetChampion) continue;
      const sessionId = frame.sessionId || file.replace(/\.jsonl$/, "");
      const confirmed = savedResults.get(sessionId);
      if (confirmed) {
        build.won = confirmed.won;
        if (confirmed.role !== "UNKNOWN") build.role = confirmed.role;
      }
      builds.push(build);
    } catch {
      continue;
    }
  }

  const nonTraining = builds.filter(b => !b.training);
  const pool = nonTraining.length ? nonTraining : builds;
  const byRole = targetRole !== "UNKNOWN" ? pool.filter(b => b.role === targetRole) : [];
  const selected = byRole.length ? byRole : pool;
  if (!selected.length) return empty;

  const counts = new Map<number, { id: number; name: string; games: number; wins: number }>();
  for (const build of selected) {
    for (const item of build.items) {
      const row = counts.get(item.id) ?? { id: item.id, name: item.name, games: 0, wins: 0 };
      row.games++;
      if (build.won === true) row.wins++;
      counts.set(item.id, row);
    }
  }

  const items = [...counts.values()]
    .sort((a, b) => {
      const scoreA = (a.wins + 1) / (a.games + 2) * 0.4 + Math.min(a.games / selected.length, 1) * 0.6;
      const scoreB = (b.wins + 1) / (b.games + 2) * 0.4 + Math.min(b.games / selected.length, 1) * 0.6;
      return scoreB - scoreA || b.games - a.games;
    })
    .slice(0, 6);

  return {
    scope: byRole.length ? "role" : "champion",
    games: selected.length,
    items,
  };
}
