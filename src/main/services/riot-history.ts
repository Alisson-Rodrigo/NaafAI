import { RiotApi, RiotError, type Fetch } from "../../core/extra/riot-api";
import { summarizeFinishedMatch } from "../../core/extra/scouting";
import { platforms, type HistoryResult, type MatchResult, type Platform } from "../../shared/match";

export class RiotHistory {
  // Only the most recent manual post-game queries, kept in memory for this account.
  private owner = "";
  private recent: MatchResult[] = [];

  forDraft(riotId: string, platform: Platform): MatchResult[] {
    return riotId && this.owner === platform + "/" + riotId.toLowerCase() ? this.recent : [];
  }

  clear() {
    this.recent = [];
    this.owner = "";
  }

  private busy = false;
  private retryAt = 0;

  constructor(private http: Fetch = fetch, private gapMs = 1250) {}

  async load(riotId: string, key: string, platform: Platform, signal: AbortSignal): Promise<HistoryResult> {
    if (!key) return { ok: false, reason: "key" };
    if (this.busy) return { ok: false, reason: "busy" };
    if (Date.now() < this.retryAt) return { ok: false, reason: "limit" };
    if (!Object.hasOwn(platforms, platform) || !/^[^#\r\n]{1,64}#[^#\r\n]{1,16}$/.test(riotId)) {
      return { ok: false, reason: "unavailable" };
    }
    this.busy = true;
    try {
      const api = new RiotApi(key, platform, platforms[platform], this.http, this.gapMs, signal);
      const [name, tag] = riotId.split("#");
      const { puuid } = await api.account(name, tag);
      if (typeof puuid !== "string" || !/^[\w-]+$/.test(puuid)) throw new Error();
      const ids = await api.matchIds(puuid, 3);
      if (!Array.isArray(ids)) throw new Error();
      const matches: MatchResult[] = [];
      for (const id of ids.slice(0, 3)) {
        if (typeof id !== "string" || !/^[A-Z0-9]+_\d+$/.test(id) || !id.startsWith(platform.toUpperCase() + "_")) continue;
        const result = summarizeFinishedMatch(await api.match(id), puuid, id);
        if (result) matches.push(result);
      }
      if (signal.aborted) return { ok: false, reason: "unavailable" };
      const owner = platform + "/" + riotId.toLowerCase();
      if (this.owner !== owner) this.clear();
      this.owner = owner;
      const distinct = new Map([...this.recent, ...matches].map(m => [m.playedAt, m]));
      this.recent = [...distinct.values()].sort((a, b) => b.playedAt - a.playedAt).slice(0, 20);
      return { ok: true, matches };
    } catch (error) {
      if (signal.aborted) return { ok: false, reason: "unavailable" };
      if (error instanceof RiotError) {
        if (error.status === 429) {
          this.retryAt = Date.now() + error.retrySeconds * 1000;
          return { ok: false, reason: "limit" };
        }
        if ([401, 403].includes(error.status)) return { ok: false, reason: "invalid" };
        if (error.status === 404) return { ok: false, reason: "missing" };
      }
      return { ok: false, reason: "network" };
    } finally {
      this.busy = false;
    }
  }
}
