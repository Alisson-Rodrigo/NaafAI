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
export function suggestBans(versus: PoolEntry[], n = 3) {
  return versus
    .filter((c) => c.games >= 3)
    .sort((a, b) => a.wins / a.games - b.wins / b.games)
    .slice(0, n);
}
