// Cliente da Riot API (BR por padrão) respeitando 429/Retry-After.
export type Fetch = typeof fetch;

export class RiotApi {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    private key: string,
    private platform = "br1",
    private region = "americas",
    private http: Fetch = fetch,
    private gapMs = 1250, // ~100 requisições / 2 min
  ) {}

  private get<T>(host: string, path: string): Promise<T> {
    const run = async (): Promise<T> => {
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, this.gapMs));
        const res = await this.http(`https://${host}.api.riotgames.com${path}`, {
          headers: { "X-Riot-Token": this.key }, redirect: "error",
        });
        if (res.status === 429) {
          const wait = Number(res.headers.get("retry-after") ?? 1);
          await new Promise((r) => setTimeout(r, wait * 1000));
          continue;
        }
        if (!res.ok) throw new Error(`Riot API ${res.status}`);
        return (await res.json()) as T;
      }
      throw new Error("Limite da Riot API excedido");
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  account(name: string, tag: string) {
    return this.get<{ puuid: string }>(this.region,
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
