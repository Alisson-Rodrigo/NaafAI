import { commentInterval, commentLimit, type CommentaryState } from "../../shared/personality";
import type { LLMProviderConfig } from "../../shared/types";

// External replies are indices only. Free-form model text never reaches the speech queue.
export async function selectObservation(options: string[], provider: LLMProviderConfig, signal: AbortSignal) {
  const OpenAI = (await import("openai")).default;
  signal.throwIfAborted();
  const client = new OpenAI({
    apiKey: provider.apiKey, baseURL: provider.endpoint.replace(/\/chat\/completions\/?$/, ""),
    maxRetries: 0, timeout: 6500,
  });
  const result = await client.chat.completions.create({
    model: provider.model, max_tokens: 12,
    messages: [
      { role: "system", content: "Escolha o comentário mais relevante para o desempenho do jogador de League of Legends. Priorize conquistas ou metas. Responda somente com o número da opção." },
      { role: "user", content: options.map((line, i) => (i + 1) + ". " + line).join("\n") },
    ],
  }, { signal });
  const choice = result.choices[0]?.message?.content?.trim() ?? "";
  return /^[1-9]$/.test(choice) ? options[Number(choice) - 1] : undefined;
}

export class LiveCommentary {
  readonly state: CommentaryState = { enabled: false, requests: 0, status: "off" };
  private lastRequest = -Infinity;
  private pending?: AbortController;
  private ready?: { message: string; fallback: boolean; time: number; ms: number };
  private recent: string[] = [];

  constructor(private select = selectObservation) {}

  enable(enabled: boolean) {
    this.cancel();
    this.state.enabled = enabled;
    this.state.status = enabled ? "waiting" : "off";
  }

  cancel() {
    this.pending?.abort();
    this.pending = undefined;
    this.ready = undefined;
    this.state.status = this.state.enabled ? "waiting" : "off";
  }

  due(time: number) {
    return this.state.enabled && !this.pending && !this.ready && this.state.requests < commentLimit &&
      time - this.lastRequest >= commentInterval;
  }

  async request(time: number, lines: string[], provider: LLMProviderConfig) {
    if (!this.due(time) || !provider.apiKey) return;
    const options = lines.filter(line => !this.recent.includes(line));
    if (options.length < 2) return;
    const request = new AbortController();
    this.pending = request;
    this.lastRequest = time;
    this.state.requests++;
    this.state.status = "loading";
    const start = performance.now();
    const choice = await this.select(options, provider, request.signal).catch(() => undefined);
    if (request.signal.aborted || request !== this.pending) return;
    this.pending = undefined;
    const fallback = !choice || !options.includes(choice);
    this.ready = { message: fallback ? options[0] : choice, fallback, time, ms: Math.round(performance.now() - start) };
    this.state.status = fallback ? "fallback" : "ready";
  }

  take(time: number, current: string[]) {
    const item = this.ready;
    if (!item) return;
    this.ready = undefined;
    if (time - item.time > 15 || !current.includes(item.message)) {
      this.state.status = "waiting";
      return;
    }
    this.recent = [item.message, ...this.recent.slice(0, 2)];
    return item;
  }
}
