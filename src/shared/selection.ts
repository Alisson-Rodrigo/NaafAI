export type Champion = { id: number; name: string; icon?: string };
export type DraftOption = { champion: Champion; games: number; wins: number };
export type RunePreview = {
  ticket: string;
  name: string;
  primary: string;
  secondary: string;
  runes: string[];
  shards: string[];
};
export type DraftState =
  | { status: "disconnected" | "waiting" | "playing" | "unavailable" }
  | {
      status: "selecting";
      phase: "planning" | "banning" | "picking" | "finalizing" | "unknown";
      allies: Champion[];
      enemies: Champion[];
      bans: Champion[];
      me?: Champion;
      sample: number;
      picks: DraftOption[];
      banOptions: DraftOption[];
      catalogAvailable: boolean;
      runes?: RunePreview;
      runeStatus: "unselected" | "missing" | "ready" | "created" | "uncertain";
    };

export type RuneResult = "created" | "stale" | "busy" | "rejected" | "uncertain";
