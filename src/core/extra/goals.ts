export interface GameStats { deaths: number; cs: number; minutes: number; win: boolean }

export function checkGoals(g: Omit<GameStats, "win"> & { win?: boolean }, maxDeaths = 4, minCsPerMin = 7) {
  return { deaths: g.deaths <= maxDeaths, cs: g.minutes > 0 && g.cs / g.minutes >= minCsPerMin };
}

/** history: do mais recente para o mais antigo. */
export function isTilting(history: { win: boolean | null }[], streak = 3) {
  return history.length >= streak && history.slice(0, streak).every((g) => g.win === false);
}
