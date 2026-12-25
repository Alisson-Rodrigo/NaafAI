export const roleLabels = {
  TOP: "Topo", JUNGLE: "Selva", MIDDLE: "Meio", BOTTOM: "Atirador", UTILITY: "Suporte", UNKNOWN: "Sem função",
};
export type Role = keyof typeof roleLabels;
export function roleOf(value: unknown): Role {
  return typeof value === "string" && Object.hasOwn(roleLabels, value) ? value as Role : "UNKNOWN";
}

export interface Goals { maxDeaths: number; minCsPerMin: number }
export type GoalSettings = Partial<Record<Role, Goals>>;
export const defaultGoals: Goals = { maxDeaths: 4, minCsPerMin: 7 };
export function validGoals(value: unknown): value is Goals {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2 ||
      !Object.hasOwn(value, "maxDeaths") || !Object.hasOwn(value, "minCsPerMin")) return false;
  const { maxDeaths, minCsPerMin } = value as Goals;
  return Number.isInteger(maxDeaths) && maxDeaths >= 0 && maxDeaths <= 30 &&
    Number.isFinite(minCsPerMin) && minCsPerMin >= 0 && minCsPerMin <= 20;
}

export type Outcome = "win" | "loss" | "unknown" | "training";
export interface SessionRow {
  sessionId: string;
  startedAt: number;
  duration: number;
  champion: string;
  role: Role;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  outcome: Outcome;
  official: boolean;
}

export interface LocalHistory {
  sessions: SessionRow[];
  goals: GoalSettings;
  skipped: number;
  duplicates: number;
  suggestPause: boolean;
  resultsUnavailable: boolean;
}
