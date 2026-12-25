// Cliente da Riot API (BR por padrão) respeitando 429/Retry-After.
export type Fetch = typeof fetch;

export class RiotError extends Error {
  constructor(readonly status: number, readonly retrySeconds: number) { super(`Riot API ${status}`); }
}

export class RiotApi {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    private key: string,
    private platform = "br1",
    private region = "americas",
    private http: Fetch = fetch,
    private gapMs = 1250,
    private signal?: AbortSignal,
  ) {}

  private get<T>(host: string, path: string): Promise<T> {
    const run = async (): Promise<T> => {
      await new Promise(resolve => setTimeout(resolve, this.gapMs));
      this.signal?.throwIfAborted();
      const timeout = AbortSignal.timeout(8000);
      const res = await this.http(`https://${host}.api.riotgames.com${path}`, {
        headers: { "X-Riot-Token": this.key }, redirect: "error",
        signal: this.signal ? AbortSignal.any([this.signal, timeout]) : timeout,
      });
      if (!res.ok) {
        const seconds = Number(res.headers.get("retry-after"));
        throw new RiotError(res.status, Number.isFinite(seconds) && seconds > 0 ? seconds : 60);
      }
      return (await res.json()) as T;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  account(name: string, tag: string) {
    return this.get<{ puuid: string }>(this.region === "sea" ? "asia" : this.region,
      `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`);
  }
  activeGame(puuid: string) {
    return this.get<{ participants: Participant[] }>(this.platform,
      `/lol/spectator/v5/active-games/by-summoner/${puuid}`);
  }
  ranks(puuid: string) {
    return this.get<Rank[]>(this.platform, `/lol/league/v4/entries/by-puuid/${puuid}`);
  }
  topMastery(puuid: string) {
    return this.get<{ championId: number }[]>(this.platform,
      `/lol/champion-mastery/v4/champion-masteries/by-puuid/${puuid}/top?count=5`);
  }
  matchIds(puuid: string, count = 20) {
    return this.get<string[]>(this.region, `/lol/match/v5/matches/by-puuid/${puuid}/ids?count=${count}`);
  }
  match(id: string) { return this.get<unknown>(this.region, `/lol/match/v5/matches/${id}`); }
  timeline(id: string) { return this.get<unknown>(this.region, `/lol/match/v5/matches/${id}/timeline`); }
}

export interface Participant { puuid: string | null; championId: number; teamId: number }
export interface Rank { queueType: string; tier: string; rank: string }
