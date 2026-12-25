import type { MatchResult } from "../../shared/match";

export interface PoolEntry { championId: number; games: number; wins: number }

/** Sugere picks do seu próprio pool; a suavização evita 1 vitória = 100%. */
export function suggestPicks(pool: PoolEntry[], unavailable: number[], n = 3) {
  return pool
    .filter((c) => !unavailable.includes(c.championId))
    .map((c) => ({ ...c, score: (c.wins + 5) / (c.games + 10) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

/** Bans: campeões contra os quais você mais perde (mínimo de 3 jogos). */
export function suggestBans(versus: PoolEntry[], n = 3, unavailable: number[] = []) {
  return versus
    .filter((c) => c.games >= 3 && !unavailable.includes(c.championId))
    .sort((a, b) => a.wins / a.games - b.wins / b.games)
    .slice(0, n);
}

export function draftFromHistory(matches: MatchResult[], unavailable: number[], pickable?: Set<number>, bannable?: Set<number>) {
  const pool = new Map<number, PoolEntry>();
  const versus = new Map<number, PoolEntry>();
  function add(target: Map<number, PoolEntry>, id: number | undefined, won: boolean) {
    if (!id || !Number.isSafeInteger(id) || id < 1) return;
    const row = target.get(id) ?? { championId: id, games: 0, wins: 0 };
    row.games++;
    if (won) row.wins++;
    target.set(id, row);
  }
  for (const match of matches) {
    add(pool, match.championId, match.won);
    for (const id of new Set(match.opponents.map(p => p.championId))) add(versus, id, match.won);
  }
  const choices = [...pool.values()].filter(p => !pickable || pickable.has(p.championId));
  const risks = [...versus.values()].filter(p =>
    (!bannable || bannable.has(p.championId)) && p.wins * 2 < p.games);
  return {
    picks: suggestPicks(choices, unavailable),
    bans: suggestBans(risks, 3, unavailable),
  };
}
