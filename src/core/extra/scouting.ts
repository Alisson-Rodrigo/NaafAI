import type { MatchResult } from "../../shared/match";

interface Participant {
  puuid: string;
  riotIdGameName?: string;
  riotIdTagline?: string;
  championName: string;
  championId?: number;
  teamId: number;
  teamPosition?: string;
  kills: number;
  deaths: number;
  assists: number;
  win: boolean;
}

function isPlayer(value: unknown): value is Participant {
  const p = value as Partial<Participant> | null;
  return !!p && typeof p.puuid === "string" && !!p.puuid.trim() && p.puuid !== "BOT" &&
    typeof p.championName === "string" && !!p.championName && typeof p.win === "boolean" &&
    Number.isInteger(p.teamId) && [p.kills, p.deaths, p.assists].every(n => Number.isInteger(n) && Number(n) >= 0);
}

// Only read the official finished match. No profile queries or player identifiers in the result.
export function summarizeFinishedMatch(raw: unknown, myPuuid: string, id: string): MatchResult | null {
  const game = raw as {
    metadata?: { matchId?: string };
    info?: { gameMode?: string; gameEndTimestamp: number; gameDuration: number; participants: unknown[] };
  } | null;
  const info = game?.info;
  if (game?.metadata?.matchId !== id || !info || !Number.isFinite(info.gameEndTimestamp) ||
    info.gameEndTimestamp <= 0 || !Number.isFinite(info.gameDuration) || info.gameDuration <= 0 ||
    !Array.isArray(info.participants)) return null;

  const players = info.participants.filter(isPlayer);
  const me = players.find(p => p.puuid === myPuuid);
  if (!me) return null;
  const counters = (p: Participant) => ({
    ...(Number.isSafeInteger(p.championId) && Number(p.championId) > 0 ? { championId: p.championId } : {}),
    champion: p.championName, kda: `${p.kills}/${p.deaths}/${p.assists}`,
  });
  return {
    matchId: id,
    ...(typeof info.gameMode === "string" ? { gameMode: info.gameMode } : {}),
    ...(typeof me.teamPosition === "string" ? { role: me.teamPosition } : {}),
    ...counters(me), won: me.win, duration: info.gameDuration, playedAt: info.gameEndTimestamp,
    opponents: players.filter(p =>
      p.teamId !== me.teamId && p.puuid !== myPuuid &&
      typeof p.riotIdGameName === "string" && p.riotIdGameName.trim() &&
      typeof p.riotIdTagline === "string" && p.riotIdTagline.trim()
    ).map(counters),
  };
}
