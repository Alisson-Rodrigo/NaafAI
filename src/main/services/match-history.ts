import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getIndexedSession, getSessionAnalysis, indexSessions, type IndexedSession } from "../../core/match-analyzer";
import { isTilting } from "../../core/extra/goals";
import { roleOf, type GoalSettings, type LocalHistory, type SessionRow } from "../../shared/history";
import type { MatchResult } from "../../shared/match";

interface Confirmation {
  sessionId: string;
  startedAt: number;
  matchId: string;
  won: boolean;
  role: string;
}
const resultsFile = (dir: string) => path.join(dir, "match-results.json");
const validMatch = (id: unknown): id is string => typeof id === "string" && /^[A-Z0-9]+_\d+$/.test(id);

async function confirmations(dir: string) {
  const saved = new Map<string, Confirmation>();
  try {
    const data = JSON.parse(await readFile(resultsFile(dir), "utf8"));
    if (!Array.isArray(data)) throw new Error("Formato inválido");
    for (const item of data) {
      if (typeof item?.sessionId !== "string" || !Number.isFinite(item.startedAt) ||
          !validMatch(item.matchId) || typeof item.won !== "boolean") throw new Error("Registro inválido");
      saved.set(item.sessionId, item);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return { saved, unavailable: true };
  }
  return { saved, unavailable: false };
}

const championKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

// Rows arrive newest first. A restart can split one match across several log files.
function distinct(rows: IndexedSession[], saved: Map<string, Confirmation>) {
  const unique: IndexedSession[] = [];
  const byRecording = new Map<string, number>();
  const latest = new Map<string, number>();
  function priority(row: IndexedSession) {
    if (saved.get(row.sessionId)?.startedAt === row.startedAt) return 2;
    return row.outcome === "unknown" ? 0 : 1;
  }
  for (const row of rows) {
    const key = JSON.stringify([row.owner, row.mode, row.championKey]);
    const recording = key + row.recordedId;
    const last = latest.get(key);
    let index = byRecording.get(recording);
    if (index === undefined && row.owner && last !== undefined && Math.abs(unique[last].startedAt - row.startedAt) <= 8000) {
      index = last;
    }
    if (index === undefined) {
      index = unique.push(row) - 1;
      latest.set(key, index);
    } else {
      const previous = unique[index];
      if (priority(row) > priority(previous) ||
          (priority(row) === priority(previous) && row.duration > previous.duration)) unique[index] = row;
    }
    byRecording.set(recording, index);
  }
  return unique;
}

// Only the existing manual post-game request can add confirmations. Never pair by list position.
export async function associateResults(dir: string, owner: string, matches: MatchResult[], signal: AbortSignal) {
  if (!owner || !matches.length || signal.aborted) return;
  const { rows } = await indexSessions(dir);
  const { saved, unavailable } = await confirmations(dir);
  if (unavailable) throw new Error("Resultados indisponíveis");
  const games = distinct(rows.filter(r => r.owner === owner.toLowerCase() && r.outcome !== "training"), saved);
  const pairs = matches.map(match => ({
    match,
    candidates: games.filter(row =>
      (!match.gameMode || match.gameMode === row.mode) &&
      championKey(match.champion) === championKey(row.championKey) &&
      Math.abs(match.playedAt - match.duration * 1000 - row.startedAt) <= 90000 &&
      Math.abs(match.duration - row.duration) <= 90 &&
      Math.abs(match.playedAt - row.startedAt - row.duration * 1000) <= 90000),
  }));
  let changed = false;
  for (const { match, candidates } of pairs) {
    if (candidates.length !== 1 || !validMatch(match.matchId)) continue;
    const row = candidates[0];
    if (pairs.filter(pair => pair.candidates.includes(row)).length !== 1) continue;
    saved.set(row.sessionId, {
      sessionId: row.sessionId, startedAt: row.startedAt, matchId: match.matchId, won: match.won, role: roleOf(match.role),
    });
    changed = true;
  }
  if (!changed || signal.aborted) return;
  const file = resultsFile(dir);
  const temp = file + "." + randomUUID() + ".tmp";
  await writeFile(temp, JSON.stringify([...saved.values()]), { flag: "wx" });
  await rename(temp, file);
}

function publicRow(row: IndexedSession, saved?: Confirmation): SessionRow {
  const { sessionId, startedAt, duration, champion, role, kills, deaths, assists, cs, outcome } = row;
  const confirmed = outcome !== "training" && saved?.startedAt === startedAt ? saved : undefined;
  return {
    sessionId, startedAt, duration, champion, kills, deaths, assists, cs,
    role: confirmed && roleOf(confirmed.role) !== "UNKNOWN" ? roleOf(confirmed.role) : role,
    outcome: confirmed ? (confirmed.won ? "win" : "loss") : outcome, official: !!confirmed,
  };
}

export async function localHistory(dir: string, goals: GoalSettings = {}, owner?: string): Promise<LocalHistory> {
  const { rows, skipped } = await indexSessions(dir);
  const { saved, unavailable } = await confirmations(dir);
  const seen = new Set<string>();
  const sessions: SessionRow[] = [];
  const recent: { win: boolean | null }[] = [];
  const account = owner?.toLowerCase() ?? rows[0]?.owner;
  for (const row of distinct(rows, saved)) {
    const record = saved.get(row.sessionId);
    const session = publicRow(row, record);
    if (session.official && record) {
      if (seen.has(record.matchId)) continue;
      seen.add(record.matchId);
    }
    sessions.push(session);
    if (account && row.owner === account && session.outcome !== "training") {
      recent.push({ win: session.outcome === "unknown" ? null : session.outcome === "win" });
    }
  }
  return {
    sessions, goals, skipped, duplicates: rows.length - sessions.length,
    suggestPause: isTilting(recent), resultsUnavailable: unavailable,
  };
}

export async function sessionDetail(dir: string, id?: string) {
  const { saved } = await confirmations(dir);
  const candidates = id === undefined
    ? distinct((await indexSessions(dir)).rows, saved)
    : [await getIndexedSession(dir, id)];
  for (const row of candidates) {
    if (!row) continue;
    try {
      const analysis = await getSessionAnalysis(dir, row.sessionId);
      return { ...analysis, outcome: publicRow(row, saved.get(row.sessionId)).outcome };
    } catch { /* A broken detail must not hide another game. */ }
  }
  return null;
}
