import { existsSync, readFileSync } from "node:fs";
import { open, readdir } from "node:fs/promises";
import path from "node:path";
import type { Champion, RunePreview } from "../../shared/selection";

export function findLeagueLock(programData = process.env.ProgramData, systemDrive = process.env.SystemDrive ?? "C:") {
  const dirs: string[] = [];
  if (programData) {
    try {
      const file = path.join(programData, "Riot Games", "RiotClientInstalls.json");
      const installs = JSON.parse(readFileSync(file, "utf8")).associated_client;
      dirs.push(...Object.keys(installs).filter(p => /^[a-z]:[\\/]/i.test(p)));
    } catch { /* Standard install path below. */ }
  }
  dirs.push(systemDrive + "/Riot Games/League of Legends");
  for (const dir of dirs) {
    const lock = path.join(dir, "lockfile");
    if (existsSync(path.join(dir, "LeagueClient.exe")) && existsSync(lock)) return lock;
  }
}

const origin = "https://ddragon.leagueoflegends.com";
export class ChampionCatalog {
  private pending?: Promise<Map<number, Champion>>;
  private expires = 0;

  constructor(private http: typeof fetch = fetch) {}

  load(): Promise<Map<number, Champion>> {
    if (!this.pending || Date.now() > this.expires) {
      this.expires = Date.now() + 3600000;
      this.pending = this.request().catch(() => {
        this.expires = Date.now() + 60000;
        return new Map<number, Champion>();
      });
    }
    return this.pending;
  }

  private async request() {
    const options = { signal: AbortSignal.timeout(4000), redirect: "error" as const };
    const versions = await this.http(origin + "/api/versions.json", options);
    if (!versions.ok) throw new Error();
    const [version] = await versions.json();
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error();
    const cdn = origin + "/cdn/" + version;
    const data = await this.http(cdn + "/data/pt_BR/champion.json", options);
    if (!data.ok) throw new Error();
    const champions = new Map<number, Champion>();
    for (const entry of Object.values((await data.json()).data) as { key: string; name: string; id: string }[]) {
      const id = Number(entry?.key);
      if (Number.isSafeInteger(id) && id > 0 && typeof entry.name === "string" && /^[a-z0-9]+$/i.test(entry.id)) {
        champions.set(id, { id, name: entry.name, icon: cdn + "/img/champion/" + entry.id + ".png" });
      }
    }
    if (!champions.size) throw new Error();
    return champions;
  }
}

type Rune = { id: number; displayName?: string };
interface LocalFrame {
  type?: string;
  activePlayerIndex?: number;
  data?: {
    allPlayers?: { championName?: string }[];
    activePlayer?: {
      riotId?: string; riotIdGameName?: string; riotIdTagLine?: string;
      fullRunes?: { primaryRuneTree: Rune; secondaryRuneTree: Rune; generalRunes: Rune[]; statRunes: Rune[] };
    };
  };
}

export interface SavedRunes {
  preview: Omit<RunePreview, "ticket">;
  body: { name: string; primaryStyleId: number; subStyleId: number; selectedPerkIds: number[]; current: true };
}

const shardNames: Record<number, string> = {
  5001: "Vida por nível", 5005: "Velocidade de ataque", 5007: "Aceleração de habilidade",
  5008: "Força adaptativa", 5010: "Velocidade de movimento", 5011: "Vida", 5013: "Tenacidade",
};

// Only reuse the local player's own setup, never another player's runes.
export function savedRunes(frame: LocalFrame, riotId: string, champion: string): SavedRunes | undefined {
  const player = frame.data?.activePlayer;
  const runes = player?.fullRunes;
  const fullId = player?.riotId || (player?.riotIdGameName && player.riotIdTagLine
    ? player.riotIdGameName + "#" + player.riotIdTagLine : "");
  if (frame.type !== "api_response" || !runes || !riotId || fullId.toLowerCase() !== riotId.toLowerCase() ||
      !Number.isInteger(frame.activePlayerIndex) ||
      frame.data?.allPlayers?.[frame.activePlayerIndex!]?.championName !== champion) return;
  const { primaryRuneTree: main, secondaryRuneTree: sub, generalRunes: perks, statRunes: stats } = runes;
  if (!Array.isArray(perks) || perks.length !== 6 || !Array.isArray(stats) || stats.length !== 3 ||
      ![main, sub, ...perks, ...stats].every(r => Number.isSafeInteger(r?.id) && r.id > 0 && r.id < 100000) ||
      main.id === sub.id || new Set(perks.map(r => r.id)).size !== 6) return;
  const label = (r: Rune) => typeof r.displayName === "string" && r.displayName.trim()
    ? r.displayName.slice(0, 64) : shardNames[r.id] ?? "Runa " + r.id;
  const name = ("NaafAI · " + champion).slice(0, 30);
  return {
    preview: { name, primary: label(main), secondary: label(sub), runes: perks.map(label), shards: stats.map(label) },
    body: { name, primaryStyleId: main.id, subStyleId: sub.id, selectedPerkIds: [...perks, ...stats].map(r => r.id), current: true },
  };
}

export async function recentRunes(dir: string, owner: string, champion: string): Promise<SavedRunes | undefined> {
  const files = (await readdir(dir, { withFileTypes: true }).catch(() => []))
    .filter(f => f.isFile() && /^session-[\dTZ-]+\.jsonl$/.test(f.name))
    .map(f => f.name).sort().reverse().slice(0, 20);
  // The first reading already contains the runes. Avoid loading long match logs.
  const buf = Buffer.alloc(256 * 1024);
  for (const file of files) {
    try {
      const handle = await open(path.join(dir, file), "r");
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0).finally(() => handle.close());
      const line = buf.toString("utf8", 0, bytesRead).split("\n", 1)[0];
      const result = savedRunes(JSON.parse(line), owner, champion);
      if (result) return result;
    } catch { /* A partial log must not hide another valid setup. */ }
  }
}
