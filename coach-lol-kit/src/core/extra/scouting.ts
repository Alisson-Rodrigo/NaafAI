import type { RiotApi } from "./riot-api";

const TIERS = ["IRON","BRONZE","SILVER","GOLD","PLATINUM","EMERALD","DIAMOND","MASTER","GRANDMASTER","CHALLENGER"];

export interface Scout { championId: number; tier: string | null; offMain: boolean }

/** Analisa o time inimigo depois que a partida começa. Ocultos são ignorados. */
export async function scoutEnemies(api: RiotApi, myPuuid: string) {
  const game = await api.activeGame(myPuuid);
  const me = game.participants.find((p) => p.puuid === myPuuid);
  if (!me) throw new Error("Jogador não encontrado na partida");

  const enemies: Scout[] = [];
  for (const p of game.participants) {
    if (p.teamId === me.teamId || !p.puuid) continue;
    const ranks = await api.ranks(p.puuid);
    const mains = await api.topMastery(p.puuid);
    const solo = ranks.find((r) => r.queueType === "RANKED_SOLO_5x5");
    enemies.push({
      championId: p.championId,
      tier: solo?.tier ?? null,
      offMain: !mains.some((m) => m.championId === p.championId),
    });
  }
  return { enemies, averageTier: averageTier(enemies.map((e) => e.tier)) };
}

export function averageTier(tiers: (string | null)[]): string | null {
  const idx = tiers.map((t) => TIERS.indexOf(t ?? "")).filter((i) => i >= 0);
  if (!idx.length) return null;
  return TIERS[Math.round(idx.reduce((a, b) => a + b, 0) / idx.length)];
}
