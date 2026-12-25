export type PowerVerdict = "ahead" | "even" | "behind";

export interface LaneMatchupStatus {
  opponent: string;
  yourGold: number;
  opponentGold: number;
  goldDiff: number;
  yourLevel: number;
  opponentLevel: number;
  levelDiff: number;
  yourItems: number;
  opponentItems: number;
  verdict: PowerVerdict;
}

export interface TeamGoldStatus {
  allyGold: number;
  enemyGold: number;
  goldDiff: number;
  verdict: PowerVerdict;
}

export interface JunglerStatus {
  champion: string;
  status: "seen" | "dead" | "timing" | "unknown";
  location?: string;
  lastSeenAt?: number;
  summary: string;
}

export interface BuildHistoryItem {
  id: number;
  name: string;
  games: number;
  wins: number;
}

export interface BuildHistorySummary {
  scope: "role" | "champion" | "none";
  games: number;
  items: BuildHistoryItem[];
}

export interface ItemSuggestion {
  id: string;
  name: string;
  price: number;
  reason: string;
  source: "counter" | "history" | "core";
  affordable: boolean;
  missingGold: number;
}

export interface TacticalFeedEntry {
  kind: "jungler" | "power" | "buy" | "threat";
  text: string;
  gameTime: number;
}

export interface TacticalSnapshot {
  archetypeLabel: string;
  roleLabel: string;
  laneMatchup: LaneMatchupStatus | null;
  teamGold: TeamGoldStatus;
  jungler: JunglerStatus | null;
  threats: string[];
  recommended: ItemSuggestion[];
  baseAdvice: string;
  history: BuildHistorySummary;
  alerts: TacticalFeedEntry[];
}
