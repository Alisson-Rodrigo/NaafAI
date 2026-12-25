import { randomUUID } from "node:crypto";
import type { Champion, DraftState, RuneResult } from "../../shared/selection";
import type { MatchResult } from "../../shared/match";
import { draftFromHistory, type PoolEntry } from "../../core/extra/draft";
import type { SavedRunes } from "./selection-data";

const sessionRoute = "/lol-champ-select/v1/session";
const accountRoute = "/lol-summoner/v1/current-summoner";
const pageRoute = "/lol-perks/v1/pages";
type Slot = { cellId?: number; championId?: number };
type Action = { type?: string; completed?: boolean; championId?: number; isInProgress?: boolean };
type Session = {
  gameId?: number | string;
  timer?: { phase?: string };
  myTeam?: Slot[];
  theirTeam?: Slot[];
  localPlayerCellId?: number;
  bans?: { myTeamBans?: number[]; theirTeamBans?: number[] };
  actions?: Action[][];
};

export interface SelectionDependencies {
  locate(): string | undefined;
  request(lock: string, route: string, method?: "GET" | "POST", body?: unknown): Promise<unknown>;
  catalog(): Promise<Map<number, Champion>>;
  history(owner: string): MatchResult[];
  saved(owner: string, champion: string): Promise<SavedRunes | undefined>;
  playing(): boolean;
}

const validId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const ids = (list: unknown): number[] => Array.isArray(list) ? list.filter(validId) : [];
const unique = (list: number[]) => [...new Set(list)];
const eligible = (value: unknown) => Array.isArray(value) ? new Set(ids(value)) : undefined;

function ownerOf(data: unknown) {
  const self = data as { gameName?: string; tagLine?: string } | null;
  return typeof self?.gameName === "string" && typeof self.tagLine === "string" && self.gameName && self.tagLine
    ? self.gameName + "#" + self.tagLine : "";
}

function project(raw: unknown) {
  const session = raw as Session | null;
  if (!session || !Array.isArray(session.myTeam) || !Array.isArray(session.theirTeam)) return;
  const actions = Array.isArray(session.actions) ? session.actions.flat().filter(Boolean) : [];
  const completed = (type: string) => ids(actions.filter(a => a.type === type && a.completed === true).map(a => a.championId));
  const allies = ids(session.myTeam.map(p => p?.championId));
  const enemies = ids(session.theirTeam.map(p => p?.championId));
  const bans = unique([...ids(session.bans?.myTeamBans), ...ids(session.bans?.theirTeamBans), ...completed("ban")]);
  const unavailable = unique([...allies, ...enemies, ...bans, ...completed("pick")]);
  const cell = session.localPlayerCellId;
  const selected = Number.isInteger(cell) && Number(cell) >= 0
    ? session.myTeam.find(p => p?.cellId === cell)?.championId : undefined;
  const champion = validId(selected) ? selected : undefined;
  const game = String(session.gameId ?? "");
  const key = champion && /^[1-9]\d*$/.test(game) ? [game, cell, champion].join("/") : undefined;
  const phase = session.timer?.phase === "FINALIZATION" ? "finalizing" as const
    : session.timer?.phase === "PLANNING" ? "planning" as const
    : actions.some(a => a.type === "ban" && a.isInProgress) ? "banning" as const
    : session.timer?.phase === "BAN_PICK" ? "picking" as const : "unknown" as const;
  return { allies, enemies, bans, unavailable, champion, key, phase };
}

export class SelectionService {
  private pending?: Promise<DraftState>;
  private preview?: { lock: string; owner: string; key: string; ticket: string; page: SavedRunes };
  private sent?: { key: string; result: "created" | "uncertain" };
  private missing?: { owner: string; key: string };
  private applying = false;
  private generation = 0;

  constructor(private deps: SelectionDependencies) {}

  close() {
    this.generation++;
    this.pending = undefined;
    this.preview = undefined;
    this.missing = undefined;
  }

  read(): Promise<DraftState> {
    if (!this.pending) {
      const generation = this.generation;
      this.pending = this.refresh(generation).catch((): DraftState => {
        if (generation === this.generation) this.preview = undefined;
        return { status: this.deps.locate() ? "unavailable" : "disconnected" };
      }).finally(() => { if (generation === this.generation) this.pending = undefined; });
    }
    return this.pending;
  }

  private async refresh(generation: number): Promise<DraftState> {
    const { locate, request, catalog, history, saved, playing } = this.deps;
    const stop = (status: "playing" | "waiting" | "disconnected" | "unavailable"): DraftState => {
      if (generation === this.generation) this.preview = undefined;
      return { status };
    };
    if (playing()) return stop("playing");
    const lock = locate();
    if (!lock) return stop("disconnected");
    const raw = await request(lock, sessionRoute).catch(error => {
      if (error instanceof Error && error.message === "LCU 404") return null;
      throw error;
    });
    if (generation !== this.generation || locate() !== lock) return stop("disconnected");
    if (raw === null) return stop("waiting");
    const draft = project(raw);
    if (!draft) return stop("waiting");

    const [account, db, pickable, bannable] = await Promise.all([
      request(lock, accountRoute).catch(() => null), catalog(),
      request(lock, "/lol-champ-select/v1/pickable-champion-ids").catch(() => null),
      request(lock, "/lol-champ-select/v1/bannable-champion-ids").catch(() => null),
    ]);
    const owner = ownerOf(account);
    const samples = owner ? history(owner) : [];
    const options = draftFromHistory(samples, draft.unavailable, eligible(pickable), eligible(bannable));
    const champ = (id: number) => db.get(id) ?? { id, name: "Campeão " + id };
    const choice = ({ championId, games, wins }: PoolEntry) => ({ champion: champ(championId), games, wins });
    const me = draft.champion ? champ(draft.champion) : undefined;
    const key = draft.key;
    let runeStatus: Extract<DraftState, { status: "selecting" }>["runeStatus"] = me ? "missing" : "unselected";
    let preview: typeof this.preview;
    if (key && this.sent?.key === key) {
      runeStatus = this.sent.result;
    } else if (key && owner && me && db.has(me.id) && !this.applying) {
      if (this.preview?.key === key && this.preview.owner === owner && this.preview.lock === lock) {
        preview = this.preview;
      } else if (this.missing?.key !== key || this.missing.owner !== owner) {
        const page = await saved(owner, me.name);
        if (page) preview = { key, lock, owner, page, ticket: randomUUID() };
        else if (generation === this.generation) this.missing = { key, owner };
      }
      if (preview) runeStatus = "ready";
    }
    if (generation !== this.generation || locate() !== lock) return stop("disconnected");
    if (playing()) return stop("playing");
    this.preview = preview;
    return {
      status: "selecting", phase: draft.phase, allies: draft.allies.map(champ), enemies: draft.enemies.map(champ),
      bans: draft.bans.map(champ), me, sample: samples.length, picks: options.picks.map(choice),
      banOptions: options.bans.map(choice), catalogAvailable: db.size > 0, runeStatus,
      runes: preview && { ...preview.page.preview, ticket: preview.ticket },
    };
  }

  async apply(ticket: unknown): Promise<RuneResult> {
    if (this.applying) return "busy";
    const pending = this.preview;
    if (!pending || pending.ticket !== ticket || this.sent?.key === pending.key) return "stale";
    this.applying = true;
    this.close(); // Consume before awaiting any reads, including concurrent refreshes.
    const generation = this.generation;
    const { request, locate, playing } = this.deps;
    try {
      if (playing() || locate() !== pending.lock) return "stale";
      const self = await request(pending.lock, accountRoute);
      if (ownerOf(self) !== pending.owner) return "stale";
      const draft = project(await request(pending.lock, sessionRoute));
      if (generation !== this.generation || playing() || locate() !== pending.lock || draft?.key !== pending.key) return "stale";
      // One create only. A lost response could mean the page already exists.
      this.sent = { key: pending.key, result: "uncertain" };
      try {
        await request(pending.lock, pageRoute, "POST", pending.page.body);
        this.sent.result = "created";
        return "created";
      } catch (error) {
        if (error instanceof Error && /^LCU 4\d\d$/.test(error.message)) {
          this.sent = undefined;
          return "rejected";
        }
        return "uncertain";
      }
    } catch { return "stale"; }
    finally { this.applying = false; }
  }
}
