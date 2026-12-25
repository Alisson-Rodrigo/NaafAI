// Only the local player's public counters cross the live IPC boundary.
export interface LiveStats {
  champion: string;
  level: number;
  gameTime: number;
  kda: string;
  gold: number;
  cs: number;
  csPerMinute: number;
}

export type CurrentMatch =
  | { phase: "waiting" }
  | { phase: "live" | "interrupted"; stats: LiveStats }
  | { phase: "ended"; recorded: boolean; hasRiotId: boolean };

export const platforms = {
  br1: "americas", na1: "americas", la1: "americas", la2: "americas",
  euw1: "europe", eun1: "europe", tr1: "europe", ru: "europe",
  kr: "asia", jp1: "asia",
  oc1: "sea", sg2: "sea", tw2: "sea", vn2: "sea",
} as const;
export type Platform = keyof typeof platforms;
export const regionNames = { americas: "Américas", europe: "Europa", asia: "Ásia", sea: "Sudeste Asiático" };

export interface MatchResult {
  matchId?: string;
  gameMode?: string;
  role?: string;
  championId?: number;
  champion: string;
  kda: string;
  won: boolean;
  duration: number;
  playedAt: number;
  opponents: { championId?: number; champion: string; kda: string }[];
}

export type HistoryResult =
  | { ok: true; matches: MatchResult[]; syncFailed?: boolean }
  | { ok: false; reason: "unavailable" | "key" | "invalid" | "missing" | "limit" | "network" | "busy" };
