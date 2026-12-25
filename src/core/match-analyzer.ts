import { fullId } from "./player-id";
import { roleOf, type SessionRow } from "../shared/history";
import { readdir, readFile, lstat, open } from "node:fs/promises";
import path from "node:path";
import type { SessionSummary } from "../shared/types";

export interface SessionAnalysis {
  [key: string]: unknown;
}

type TeamCode = "ORDER" | "CHAOS";
type TeamStats = Record<TeamCode, number>;
type RawEntry = Record<string, any>;
type SnapshotEntry = {
  ts: string;
  sessionId: string;
  gameTime: number;
  activePlayer?: RawEntry;
  data: Record<string, any>;
};
type TimelineItem = { itemID: number; displayName: string };

const cache = new Map<string, { cacheKey: string; analysis: SessionAnalysis }>();

function safeNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatClock(totalSeconds: unknown): string {
  const value = Math.max(0, Math.floor(safeNumber(totalSeconds)));
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function parseJsonLines(rawText: string): RawEntry[] {
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function localPlayer(entry: RawEntry): RawEntry | undefined {
  const { activePlayer, allPlayers } = entry.data;
  const owner = fullId(activePlayer);
  if (Number.isInteger(entry.activePlayerIndex)) {
    const player = allPlayers[entry.activePlayerIndex];
    if (owner && fullId(player) && fullId(player) !== owner) return;
    return player;
  }
  // Older JSONL files have no activePlayerIndex. Require a unique match.
  const candidates = allPlayers.filter((p: RawEntry) => owner ? fullId(p) === owner :
    activePlayer?.summonerName && p?.summonerName === activePlayer.summonerName);
  return candidates.length === 1 ? candidates[0] : undefined;
}

function normalizeSnapshots(entries: RawEntry[]): SnapshotEntry[] {
  return entries
    .filter((entry) => entry.type === "api_response" && entry.data?.gameData && Array.isArray(entry.data?.allPlayers))
    .map((entry) => ({
      ts: entry.ts,
      sessionId: entry.sessionId,
      gameTime: safeNumber(entry.gameTime ?? entry.data?.gameData?.gameTime),
      activePlayer: localPlayer(entry),
      data: entry.data
    }))
    .sort((left, right) => left.gameTime - right.gameTime);
}

function dedupeEvents(events: RawEntry[]): RawEntry[] {
  const seen = new Set<string>();
  const result: RawEntry[] = [];

  for (const event of events) {
    if (!event || typeof event !== "object") continue;

    const key = event.EventID !== undefined
      ? `id:${event.EventID}`
      : [
          event.EventName,
          safeNumber(event.EventTime),
          event.KillerName,
          event.VictimName,
          event.TurretKilled,
          event.InhibKilled
        ].join("|");

    if (seen.has(key)) continue;
    seen.add(key);
    result.push(event);
  }

  return result.sort((left, right) => safeNumber(left.EventTime) - safeNumber(right.EventTime));
}

function buildPlayerLookup(players: RawEntry[]): Map<string, RawEntry> {
  const lookup = new Map<string, RawEntry>();

  for (const player of players) {
    const keys = [
      player?.summonerName,
      player?.riotId,
      player?.riotIdGameName,
      player?.championName
    ].filter(Boolean);

    for (const key of keys) {
      lookup.set(key, player);
      if (typeof key === "string" && key.includes("#")) {
        lookup.set(key.split("#")[0], player);
      }
    }
  }

  return lookup;
}

function getStructureOwner(structureName: unknown): TeamCode | null {
  const name = String(structureName ?? "").toUpperCase();
  if (name.includes("TORDER")) return "ORDER";
  if (name.includes("TCHAOS")) return "CHAOS";
  return null;
}

function getOppositeTeam(team: TeamCode | null): TeamCode | null {
  if (team === "ORDER") return "CHAOS";
  if (team === "CHAOS") return "ORDER";
  return null;
}

function createEmptyTeamStats(): TeamStats {
  return {
    ORDER: 0,
    CHAOS: 0
  };
}

function groupPlayersByTeam(players: RawEntry[]): Record<TeamCode, RawEntry[]> {
  return {
    ORDER: players.filter((player) => player.team === "ORDER"),
    CHAOS: players.filter((player) => player.team === "CHAOS")
  };
}

function summarizeTeam(players: RawEntry[]) {
  return {
    kills: players.reduce((sum, player) => sum + safeNumber(player?.scores?.kills), 0),
    deaths: players.reduce((sum, player) => sum + safeNumber(player?.scores?.deaths), 0),
    assists: players.reduce((sum, player) => sum + safeNumber(player?.scores?.assists), 0),
    cs: players.reduce((sum, player) => sum + safeNumber(player?.scores?.creepScore), 0),
    wards: Math.round(players.reduce((sum, player) => sum + safeNumber(player?.scores?.wardScore), 0) * 10) / 10,
    averageLevel:
      players.length === 0
        ? 0
        : Math.round((players.reduce((sum, player) => sum + safeNumber(player?.level), 0) / players.length) * 10) / 10
  };
}

function getPlayerKillParticipation(player: RawEntry, teamKills: number): number {
  if (!teamKills) return 0;
  const scores = player?.scores ?? {};
  return Math.round((((safeNumber(scores.kills) + safeNumber(scores.assists)) / teamKills) * 100) * 10) / 10;
}

function buildPlayerSummary(player: RawEntry, teamKills: number) {
  const scores = player?.scores ?? {};
  return {
    summonerName: player?.summonerName ?? "",
    riotIdGameName: player?.riotIdGameName ?? "",
    championName: player?.championName ?? "Unknown",
    team: player?.team ?? "UNKNOWN",
    position: player?.position ?? "UNKNOWN",
    level: safeNumber(player?.level),
    kills: safeNumber(scores.kills),
    deaths: safeNumber(scores.deaths),
    assists: safeNumber(scores.assists),
    cs: safeNumber(scores.creepScore),
    wardScore: Math.round(safeNumber(scores.wardScore) * 10) / 10,
    isDead: Boolean(player?.isDead),
    killParticipation: getPlayerKillParticipation(player, teamKills),
    items: Array.isArray(player?.items)
      ? player.items
          .filter((item) => safeNumber(item?.slot) < 6)
          .map((item) => item?.displayName)
          .filter(Boolean)
      : []
  };
}

function buildItemTimeline(snapshots: SnapshotEntry[], activePlayerName: string) {
  const timeline: Array<{ time: number; clock: string; added: string[]; removed: string[] }> = [];
  let previousItems: TimelineItem[] = [];

  for (const snapshot of snapshots) {
    const player = snapshot.activePlayer ?? snapshot.data.allPlayers.find((entry: RawEntry) => entry?.summonerName === activePlayerName);
    if (!player) continue;

    const currentItems: TimelineItem[] = (player.items ?? [])
      .filter((item: RawEntry) => safeNumber(item?.slot) < 6)
      .map((item: RawEntry): TimelineItem => ({
        itemID: safeNumber(item?.itemID),
        displayName: item?.displayName ?? ""
      }))
      .filter((item: TimelineItem) => item.displayName.length > 0);

    const currentIds = new Set(currentItems.map((item: TimelineItem) => item.itemID));
    const previousIds = new Set(previousItems.map((item: TimelineItem) => item.itemID));

    const added = currentItems
      .filter((item: TimelineItem) => !previousIds.has(item.itemID))
      .map((item: TimelineItem) => item.displayName);

    const removed = previousItems
      .filter((item: TimelineItem) => !currentIds.has(item.itemID))
      .map((item: TimelineItem) => item.displayName);

    if (added.length > 0 || removed.length > 0) {
      timeline.push({
        time: snapshot.gameTime,
        clock: formatClock(snapshot.gameTime),
        added,
        removed
      });
    }

    previousItems = currentItems;
  }

  return timeline;
}

function buildObjectiveSummary(events: RawEntry[], playerLookup: Map<string, RawEntry>) {
  const summary: any = {
    dragonsByTeam: createEmptyTeamStats(),
    dragonTypes: [],
    baronsByTeam: createEmptyTeamStats(),
    heraldsByTeam: createEmptyTeamStats(),
    grubsByTeam: createEmptyTeamStats(),
    towersByTeam: createEmptyTeamStats(),
    inhibsByTeam: createEmptyTeamStats(),
    stolenObjectives: []
  };

  for (const event of events) {
    const eventName = event?.EventName;
    const killer = playerLookup.get(event?.KillerName);
    const killerTeam = (killer?.team ?? null) as TeamCode | null;

    if (eventName === "DragonKill" && killerTeam) {
      summary.dragonsByTeam[killerTeam] += 1;
      summary.dragonTypes.push({
        time: safeNumber(event.EventTime),
        clock: formatClock(event.EventTime),
        team: killerTeam,
        dragonType: event?.DragonType ?? "Unknown",
        stolen: String(event?.Stolen) === "True"
      });
      if (String(event?.Stolen) === "True") {
        summary.stolenObjectives.push({
          time: safeNumber(event.EventTime),
          clock: formatClock(event.EventTime),
          label: `${killer?.championName ?? event?.KillerName} roubou dragon ${event?.DragonType ?? ""}`.trim()
        });
      }
    }

    if (eventName === "BaronKill" && killerTeam) {
      summary.baronsByTeam[killerTeam] += 1;
      if (String(event?.Stolen) === "True") {
        summary.stolenObjectives.push({
          time: safeNumber(event.EventTime),
          clock: formatClock(event.EventTime),
          label: `${killer?.championName ?? event?.KillerName} roubou Baron`
        });
      }
    }

    if ((eventName === "HeraldKill" || eventName === "RiftHeraldKill") && killerTeam) {
      summary.heraldsByTeam[killerTeam] += 1;
    }

    if ((eventName === "HordeKill" || eventName === "VoidGrubKill") && killerTeam) {
      summary.grubsByTeam[killerTeam] += 1;
    }

    if (eventName === "TurretKilled") {
      const structureOwner = getStructureOwner(event?.TurretKilled);
      const creditedTeam = getOppositeTeam(structureOwner);
      if (creditedTeam) summary.towersByTeam[creditedTeam] += 1;
    }

    if (eventName === "InhibKilled") {
      const structureOwner = getStructureOwner(event?.InhibKilled);
      const creditedTeam = getOppositeTeam(structureOwner);
      if (creditedTeam) summary.inhibsByTeam[creditedTeam] += 1;
    }
  }

  return summary;
}

function sampleSnapshots(snapshots: SnapshotEntry[], intervalSeconds = 30): SnapshotEntry[] {
  const samples: SnapshotEntry[] = [];
  let nextTime = 0;

  for (const snapshot of snapshots) {
    if (samples.length === 0 || snapshot.gameTime >= nextTime) {
      samples.push(snapshot);
      nextTime = snapshot.gameTime + intervalSeconds;
    }
  }

  const lastSnapshot = snapshots[snapshots.length - 1];
  if (lastSnapshot && samples[samples.length - 1] !== lastSnapshot) {
    samples.push(lastSnapshot);
  }

  return samples;
}

function buildKillLeadSeries(
  sampledSnapshots: SnapshotEntry[],
  events: RawEntry[],
  playerLookup: Map<string, RawEntry>,
  activeTeam: TeamCode
) {
  const points: Array<{ time: number; clock: string; activeTeamKills: number; enemyTeamKills: number; lead: number }> = [];
  let eventIndex = 0;
  let orderKills = 0;
  let chaosKills = 0;
  const championKillEvents = events.filter((event) => event?.EventName === "ChampionKill");

  for (const snapshot of sampledSnapshots) {
    while (eventIndex < championKillEvents.length && safeNumber(championKillEvents[eventIndex].EventTime) <= snapshot.gameTime) {
      const event = championKillEvents[eventIndex];
      const killerTeam = playerLookup.get(event?.KillerName)?.team;
      if (killerTeam === "ORDER") orderKills += 1;
      if (killerTeam === "CHAOS") chaosKills += 1;
      eventIndex += 1;
    }

    const activeKills = activeTeam === "ORDER" ? orderKills : chaosKills;
    const enemyKills = activeTeam === "ORDER" ? chaosKills : orderKills;

    points.push({
      time: snapshot.gameTime,
      clock: formatClock(snapshot.gameTime),
      activeTeamKills: activeKills,
      enemyTeamKills: enemyKills,
      lead: activeKills - enemyKills
    });
  }

  return points;
}

function buildGoldSeries(sampledSnapshots: SnapshotEntry[]) {
  return sampledSnapshots.map((snapshot) => ({
    time: snapshot.gameTime,
    clock: formatClock(snapshot.gameTime),
    value: Math.round(safeNumber(snapshot.data?.activePlayer?.currentGold))
  }));
}

function buildLevelSeries(sampledSnapshots: SnapshotEntry[], activePlayerName: string) {
  return sampledSnapshots.map((snapshot) => {
    const player = snapshot.activePlayer ?? snapshot.data?.allPlayers?.find((entry: RawEntry) => entry?.summonerName === activePlayerName);
    return {
      time: snapshot.gameTime,
      clock: formatClock(snapshot.gameTime),
      value: safeNumber(player?.level ?? snapshot.data?.activePlayer?.level)
    };
  });
}

function buildEventFeed(events: RawEntry[], playerLookup: Map<string, RawEntry>) {
  return events.map((event) => {
    const eventName = event?.EventName ?? "Unknown";
    const time = safeNumber(event?.EventTime);
    const killer = playerLookup.get(event?.KillerName);
    const victim = playerLookup.get(event?.VictimName);
    const killerLabel = killer?.championName ?? event?.KillerName ?? "";
    const victimLabel = victim?.championName ?? event?.VictimName ?? "";

    let category = "macro";
    let label = eventName;
    let team = killer?.team ?? null;

    if (eventName === "ChampionKill") {
      category = "kill";
      label = `${killerLabel} eliminou ${victimLabel}`;
    } else if (eventName === "DragonKill") {
      category = "objective";
      label = `${killerLabel || event?.KillerName} garantiu dragon ${event?.DragonType ?? ""}`.trim();
    } else if (eventName === "BaronKill") {
      category = "objective";
      label = `${killerLabel || event?.KillerName} garantiu Baron`;
    } else if (eventName === "HeraldKill" || eventName === "RiftHeraldKill") {
      category = "objective";
      label = `${killerLabel || event?.KillerName} garantiu Arauto`;
    } else if (eventName === "HordeKill" || eventName === "VoidGrubKill") {
      category = "objective";
      label = `${killerLabel || event?.KillerName} garantiu Vastilarva`;
    } else if (eventName === "TurretKilled") {
      category = "structure";
      label = `Torre caiu: ${event?.TurretKilled ?? "desconhecida"}`;
      team = getOppositeTeam(getStructureOwner(event?.TurretKilled));
    } else if (eventName === "InhibKilled") {
      category = "structure";
      label = `Inibidor caiu: ${event?.InhibKilled ?? "desconhecido"}`;
      team = getOppositeTeam(getStructureOwner(event?.InhibKilled));
    } else if (eventName === "Multikill") {
      category = "kill";
      label = `${killerLabel || event?.KillerName} fez multikill x${safeNumber(event?.KillStreak)}`;
    } else if (eventName === "FirstBlood") {
      category = "kill";
      label = `First blood para ${event?.Recipient ?? "desconhecido"}`;
    }

    return {
      id: event?.EventID ?? `${eventName}-${time}`,
      time,
      clock: formatClock(time),
      type: eventName,
      category,
      team,
      label
    };
  });
}

function getImpactScore(player: RawEntry): number {
  const scores = player?.scores ?? {};
  return (
    safeNumber(scores.kills) * 3 +
    safeNumber(scores.assists) * 1.4 -
    safeNumber(scores.deaths) * 1.6 +
    safeNumber(scores.creepScore) / 18 +
    safeNumber(scores.wardScore) / 12 +
    safeNumber(player?.level)
  );
}

function getBloodiestMinute(events: RawEntry[]) {
  const buckets = new Map<number, number>();

  for (const event of events) {
    if (event?.EventName !== "ChampionKill") continue;
    const minute = Math.floor(safeNumber(event?.EventTime) / 60);
    buckets.set(minute, (buckets.get(minute) ?? 0) + 1);
  }

  let bestMinute: number | null = null;
  let bestKills = 0;
  for (const [minute, kills] of buckets.entries()) {
    if (kills > bestKills) {
      bestMinute = minute;
      bestKills = kills;
    }
  }

  if (bestMinute === null) {
    return { label: "-", kills: 0 };
  }

  return {
    label: `${String(bestMinute).padStart(2, "0")}:00`,
    kills: bestKills
  };
}

function getBiggestMultikill(events: RawEntry[], playerLookup: Map<string, RawEntry>) {
  const multikills = events.filter((event) => event?.EventName === "Multikill");
  if (multikills.length === 0) return null;

  const best = multikills.reduce((current, candidate) => {
    return safeNumber(candidate?.KillStreak) > safeNumber(current?.KillStreak) ? candidate : current;
  });

  return {
    size: safeNumber(best?.KillStreak),
    clock: formatClock(best?.EventTime),
    player: playerLookup.get(best?.KillerName)?.championName ?? best?.KillerName ?? "Unknown"
  };
}

function buildInsights({
  activePlayer,
  rawPlayers,
  objectives,
  overview,
  killLead,
  activeTeam
}: {
  activePlayer: any;
  rawPlayers: RawEntry[];
  objectives: any;
  overview: any;
  killLead: Array<{ lead: number }>;
  activeTeam: TeamCode;
}) {
  const insights: string[] = [];
  const activeTeamLabel = activeTeam === "ORDER" ? "ORDER" : "CHAOS";
  const enemyTeamLabel: TeamCode = activeTeamLabel === "ORDER" ? "CHAOS" : "ORDER";
  const impactSorted = [...rawPlayers].sort((left, right) => getImpactScore(right) - getImpactScore(left));
  const mvp = impactSorted[0];

  if (activePlayer) {
    insights.push(`${activePlayer.championName} terminou ${activePlayer.kills}/${activePlayer.deaths}/${activePlayer.assists} com ${activePlayer.killParticipation}% KP`);
  }

  if (mvp) {
    insights.push(
      `${mvp.championName} foi o maior impacto do jogo com ${safeNumber(mvp?.scores?.kills)}/${safeNumber(mvp?.scores?.deaths)}/${safeNumber(mvp?.scores?.assists)}`
    );
  }

  insights.push(
    `${activeTeamLabel} controlou ${objectives.dragonsByTeam[activeTeamLabel]} dragoes e ${objectives.baronsByTeam[activeTeamLabel]} Barons; ${enemyTeamLabel} ficou com ${objectives.dragonsByTeam[enemyTeamLabel]} e ${objectives.baronsByTeam[enemyTeamLabel]}`
  );

  if (overview.firstBloodAt > 0) {
    insights.push(`First blood saiu em ${formatClock(overview.firstBloodAt)}`);
  }

  if (overview.bloodiestMinute.kills > 0) {
    insights.push(`Minuto mais sangrento: ${overview.bloodiestMinute.label} com ${overview.bloodiestMinute.kills} abates`);
  }

  if (objectives.stolenObjectives.length > 0) {
    insights.push(`Houve ${objectives.stolenObjectives.length} objetivo(s) roubado(s) na sessao`);
  }

  if (killLead.length > 0) {
    const leads = killLead.map((point) => point.lead);
    const maxLead = Math.max(...leads);
    const minLead = Math.min(...leads);
    if (maxLead >= 5 || minLead <= -5) {
      const side = Math.abs(maxLead) >= Math.abs(minLead) ? activeTeamLabel : enemyTeamLabel;
      const lead = Math.max(Math.abs(maxLead), Math.abs(minLead));
      insights.push(`Maior vantagem de abates foi de ${lead} para ${side}`);
    }
  }

  return insights.slice(0, 6);
}

function buildOverview(
  events: RawEntry[],
  objectives: any,
  teamStats: Record<TeamCode, any>,
  durationSeconds: number,
  playerLookup: Map<string, RawEntry>
) {
  const firstBlood = events.find((event) => event?.EventName === "FirstBlood");
  const championKills = events.filter((event) => event?.EventName === "ChampionKill").length;
  const bloodiestMinute = getBloodiestMinute(events);
  const biggestMultikill = getBiggestMultikill(events, playerLookup);

  return {
    durationSeconds,
    totalKills: championKills,
    firstBloodAt: firstBlood ? safeNumber(firstBlood.EventTime) : 0,
    dragons: objectives.dragonsByTeam.ORDER + objectives.dragonsByTeam.CHAOS,
    barons: objectives.baronsByTeam.ORDER + objectives.baronsByTeam.CHAOS,
    heralds: objectives.heraldsByTeam.ORDER + objectives.heraldsByTeam.CHAOS,
    grubs: objectives.grubsByTeam.ORDER + objectives.grubsByTeam.CHAOS,
    towers: objectives.towersByTeam.ORDER + objectives.towersByTeam.CHAOS,
    inhibs: objectives.inhibsByTeam.ORDER + objectives.inhibsByTeam.CHAOS,
    orderKills: teamStats.ORDER.kills,
    chaosKills: teamStats.CHAOS.kills,
    bloodiestMinute,
    biggestMultikill
  };
}

async function analyzeFile(filePath: string): Promise<SessionAnalysis> {
  const fileInfo = await lstat(filePath);
  if (!fileInfo.isFile()) throw new Error("Arquivo inválido.");
  const cacheKey = `${fileInfo.size}:${fileInfo.mtimeMs}`;

  const cached = cache.get(filePath);
  if (cached?.cacheKey === cacheKey) {
    return cached.analysis;
  }

  const rawText = await readFile(filePath, "utf8");
  const entries = parseJsonLines(rawText);
  const snapshots = normalizeSnapshots(entries);

  if (snapshots.length === 0) {
    throw new Error(`Nenhum snapshot valido encontrado em ${path.basename(filePath)}.`);
  }

  const firstSnapshot = snapshots[0];
  const lastSnapshot = snapshots[snapshots.length - 1]!;
  const sessionId = path.basename(filePath).replace(/^session-/, "").replace(/\.jsonl$/, "");
  const activePlayerName = lastSnapshot.data?.activePlayer?.summonerName ?? lastSnapshot.activePlayer?.riotIdGameName ?? lastSnapshot.activePlayer?.riotId ?? "";
  const activePlayerEntry = lastSnapshot.activePlayer ?? null;
  const allPlayers = Array.isArray(lastSnapshot.data?.allPlayers) ? lastSnapshot.data.allPlayers : [];
  const playerLookup = buildPlayerLookup(allPlayers);
  const activeTeam: TeamCode = activePlayerEntry?.team === "CHAOS" ? "CHAOS" : "ORDER";
  const teamPlayers = groupPlayersByTeam(allPlayers);
  const teamStats = {
    ORDER: summarizeTeam(teamPlayers.ORDER),
    CHAOS: summarizeTeam(teamPlayers.CHAOS)
  };
  const events = dedupeEvents(lastSnapshot.data?.events?.Events ?? []);
  const objectives = buildObjectiveSummary(events, playerLookup);
  const overview = buildOverview(events, objectives, teamStats, lastSnapshot.gameTime, playerLookup);
  const sampledSnapshots = sampleSnapshots(snapshots, 30);
  const killLead = buildKillLeadSeries(sampledSnapshots, events, playerLookup, activeTeam);
  const activePlayerSummary = activePlayerEntry
    ? buildPlayerSummary(activePlayerEntry, teamStats[activeTeam].kills)
    : null;

  const analysis = {
    meta: {
      sessionId,
      fileName: path.basename(filePath),
      sourcePath: filePath,
      sizeBytes: fileInfo.size,
      modifiedAt: fileInfo.mtime.toISOString(),
      firstSnapshotAt: firstSnapshot.ts,
      lastSnapshotAt: lastSnapshot.ts,
      snapshotCount: snapshots.length,
      durationSeconds: lastSnapshot.gameTime,
      durationLabel: formatClock(lastSnapshot.gameTime),
      mapName: lastSnapshot.data?.gameData?.mapName ?? "Unknown",
      gameMode: lastSnapshot.data?.gameData?.gameMode ?? "Unknown",
      activePlayerName,
      activeChampion: activePlayerEntry?.championName ?? "Unknown",
      activeTeam
    },
    overview,
    finalFrame: {
      activePlayer: activePlayerSummary,
      teams: {
        ORDER: {
          code: "ORDER",
          totals: teamStats.ORDER,
          players: teamPlayers.ORDER
            .map((player: RawEntry) => buildPlayerSummary(player, teamStats.ORDER.kills))
            .sort((left, right) => right.kills - left.kills || right.assists - left.assists)
        },
        CHAOS: {
          code: "CHAOS",
          totals: teamStats.CHAOS,
          players: teamPlayers.CHAOS
            .map((player: RawEntry) => buildPlayerSummary(player, teamStats.CHAOS.kills))
            .sort((left, right) => right.kills - left.kills || right.assists - left.assists)
        }
      }
    },
    objectives,
    charts: {
      gold: buildGoldSeries(sampledSnapshots),
      level: buildLevelSeries(sampledSnapshots, activePlayerName),
      killLead
    },
    itemTimeline: buildItemTimeline(snapshots, activePlayerName),
    events: buildEventFeed(events, playerLookup),
    insights: buildInsights({
      activePlayer: activePlayerSummary,
      rawPlayers: allPlayers,
      objectives,
      overview,
      killLead,
      activeTeam
    })
  };

  if (cache.size >= 5) cache.clear();
  cache.set(filePath, { cacheKey, analysis });
  return analysis;
}

export interface IndexedSession extends SessionRow {
  owner: string;
  mode: string;
  championKey: string;
  recordedId: string;
  sizeBytes: number;
}

const summaries = new Map<string, { key: string; row: IndexedSession }>();
const validId = (id: unknown): id is string => typeof id === "string" && /^[\w-]{1,100}$/.test(id);

function indexFrame(frame: RawEntry, sessionId: string, sizeBytes: number): IndexedSession | undefined {
  if (frame?.type !== "api_response" || !Array.isArray(frame.data?.allPlayers)) return;
  const { gameData, activePlayer, events } = frame.data;
  const player = localPlayer(frame);
  const duration = frame.gameTime ?? gameData?.gameTime;
  const end = Date.parse(frame.ts);
  if (!Number.isFinite(new Date(end - Math.round(duration * 1000)).getTime())) return;
  if (!gameData || !Number.isFinite(end) || !Number.isFinite(duration) || duration < 0 ||
      typeof player?.championName !== "string" || !player.championName) return;
  const { kills, deaths, assists, creepScore: cs } = player.scores ?? {};
  if (![kills, deaths, assists, cs].every(n => Number.isSafeInteger(n) && n >= 0)) return;
  const mode = typeof gameData.gameMode === "string" ? gameData.gameMode.toUpperCase() : "";
  const result = Array.isArray(events?.Events)
    ? events.Events.find((e: RawEntry) => e?.EventName === "GameEnd")?.Result : undefined;
  const raw = player.rawChampionName;
  return {
    sessionId, sizeBytes, recordedId: validId(frame.sessionId) ? frame.sessionId : sessionId,
    owner: (fullId(activePlayer) ?? fullId(player) ?? "").toLowerCase(),
    startedAt: end - Math.round(duration * 1000), duration, mode,
    champion: player.championName, championKey: typeof raw === "string" && raw.startsWith("game_character_displayname_")
      ? raw.slice("game_character_displayname_".length) : player.championName,
    role: roleOf(player.position), kills, deaths, assists, cs, official: false,
    outcome: mode === "PRACTICETOOL" ? "training" : result === "Win" ? "win" : result === "Lose" ? "loss" : "unknown",
  };
}

// Read backwards by complete lines. Most sessions need only the last block, even for a long game.
async function readSummary(file: string, id: string): Promise<IndexedSession | undefined> {
  const info = await lstat(file);
  if (!info.isFile()) return;
  const key = info.size + ":" + info.mtimeMs;
  const cached = summaries.get(file);
  if (cached?.key === key) return cached.row;
  const handle = await open(file, "r");
  try {
    let tail = Buffer.alloc(0);
    let offset = info.size;
    while (offset > 0) {
      const length = Math.min(offset, 128 * 1024);
      offset -= length;
      const block = Buffer.alloc(length);
      const { bytesRead } = await handle.read(block, 0, length, offset);
      if (bytesRead !== length) return;
      const bytes = Buffer.concat([block, tail]);
      const split = offset ? bytes.indexOf(10) : -1;
      if (offset && split === -1) {
        if (bytes.length > 4 * 1024 * 1024) return;
        tail = bytes;
        continue;
      }
      tail = bytes.subarray(0, Math.max(split, 0));
      const lines = bytes.toString("utf8", split + 1).split("\n");
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].trim()) continue;
        try {
          const row = indexFrame(JSON.parse(lines[i]), id, info.size);
          if (row) {
            summaries.set(file, { key, row });
            return row;
          }
        } catch { /* An interrupted write can leave a partial last line. */ }
      }
    }
  } finally {
    await handle.close();
  }
}

export async function getIndexedSession(dir: string, id: string) {
  if (!validId(id)) return;
  return readSummary(path.join(dir, "session-" + id + ".jsonl"), id).catch(() => undefined);
}

export async function indexSessions(sourceDir: string) {
  const rows: IndexedSession[] = [];
  let skipped = 0;
  const entries = await readdir(sourceDir, { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith("session-") || !entry.name.endsWith(".jsonl")) continue;
    const id = entry.name.slice(8, -6);
    const row = await getIndexedSession(sourceDir, id);
    if (row) rows.push(row);
    else skipped++;
  }
  rows.sort((a, b) => b.startedAt - a.startedAt || b.duration - a.duration);
  return { rows, skipped };
}

export async function listSessionSummaries(sourceDir: string): Promise<SessionSummary[]> {
  const { rows } = await indexSessions(sourceDir);
  return rows.map(({ sessionId, startedAt, sizeBytes }) => ({
    sessionId, filename: "session-" + sessionId + ".jsonl", startTime: new Date(startedAt).toISOString(), sizeBytes,
  }));
}

export async function getSessionAnalysis(sourceDir: string, sessionId: string): Promise<SessionAnalysis> {
  if (!validId(sessionId)) throw new Error("Sessão inválida.");
  const filePath = path.join(sourceDir, "session-" + sessionId + ".jsonl");
  return analyzeFile(filePath);
}
