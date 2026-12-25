import type { TacticalSnapshot, PowerVerdict } from "../../shared/tactics";
import { commentInterval, commentLimit, frequencies, personality, styles, type CommentaryState } from "../../shared/personality";
import { useEffect, useState } from "react";
import type { TabId } from "../App";
import type { EngineState, FerroConfig } from "../../shared/types";
import type { CurrentMatch as Match, HistoryResult, Platform } from "../../shared/match";
import { platforms, regionNames } from "../../shared/match";
import "../styles/current-match.css";

type Navigate = { onNavigate: (tab: TabId) => void };
const labels = { waiting: "Aguardando", live: "Ao vivo", interrupted: "Reconectando", ended: "Encerrada" };
const errors = {
  unavailable: "O histórico só fica disponível depois de uma partida identificada.",
  key: "Configure uma chave da Riot para consultar o histórico.",
  invalid: "A Riot recusou a chave. Confira se ela é válida e se ainda está ativa.",
  missing: "A Riot não encontrou a conta ou a partida. Confira o servidor e tente mais tarde.",
  limit: "Limite de consultas atingido. Aguarde a liberação da Riot antes de tentar novamente.",
  network: "Não foi possível consultar a Riot agora. Confira sua conexão e tente de novo.",
  busy: "Já existe uma consulta em andamento.",
};
function clock(seconds: number) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)].map(n => String(n).padStart(2, "0")).join(":");
}

function RiotReview({ platform, onNavigate, onUpdated }: Navigate & { platform: Platform; onUpdated: () => void }) {
  const [history, setHistory] = useState<HistoryResult>();
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    try {
      const next = await window.ferroAPI.getRiotHistory();
      setHistory(next);
      if (next.ok) onUpdated();
    } catch {
      setHistory({ ok: false, reason: "network" });
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="card-glass p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Suas últimas partidas</h3>
        <button className="text-sm text-teal-200 hover:underline" onClick={() => onNavigate("settings")}>
          {platform.toUpperCase()} · {regionNames[platforms[platform]]} ↗
        </button>
      </div>
      <p className="my-3 text-sm text-slate-300">
        Use o Riot ID detectado nesta sessão para consultar até três partidas concluídas. O resultado mais recente pode demorar a aparecer.
      </p>
      <button className="btn-ghost" onClick={load} disabled={loading}>
        {loading ? "Consultando…" : history ? "Atualizar histórico" : "Consultar histórico"}
      </button>
      {history && !history.ok && <p role="alert" className="mt-3 text-sm text-amber-200">{errors[history.reason]}</p>}
      {history?.ok && history.syncFailed && <p role="alert">Não foi possível salvar as confirmações no histórico local.</p>}
      {history?.ok && !history.matches.length && <p role="status" className="mt-3 text-sm">Nenhuma partida concluída neste servidor.</p>}
      {history?.ok && history.matches.map(game => (
        <details key={game.playedAt} className="mt-4 border-t border-white/10 pt-3 text-sm">
          <summary className="cursor-pointer">
            <strong className={game.won ? "text-teal-200" : "text-rose-300"}>{game.won ? "Vitória" : "Derrota"}</strong>
            {" · "}{game.champion} · {game.kda} · {clock(game.duration)} · {new Date(game.playedAt).toLocaleString("pt-BR")}
          </summary>
          <p className="mt-3 text-slate-400">Equipe adversária · KDA final</p>
          <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
            {game.opponents.map((player, i) => <li key={i}>{player.champion} · {player.kda}</li>)}
          </ul>
          {!game.opponents.length && <p>Sem dados disponíveis.</p>}
        </details>
      ))}
    </section>
  );
}

function MatchCommentary({ config, commentary, source }: {
  config: FerroConfig; commentary?: CommentaryState; source?: EngineState["lastMessageSource"];
}) {
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = commentary?.enabled === true;
  const provider = config.llm.activeProvider;
  if (!config.coach.tacticalAlerts || config.messages.generico?.enabled === false) return null;
  const available = provider !== "none" && config.llm.providers[provider]?.hasApiKey;
  const count = commentary?.requests ?? 0;
  const status = !active ? "Comentários locais" : commentary?.status === "loading" ? "Consultando IA…" :
    commentary?.status === "fallback" ? "IA indisponível · Comentário local" :
    count >= commentLimit ? "Limite da partida atingido" : "IA ativa nesta partida";
  return <section className="card-glass space-y-2 p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="text-teal-200">{status}</strong>
      <span className="text-slate-300">{active ? count + " de " + commentLimit + " consultas" :
        source === "llm" ? "Último comentário escolhido pela IA" : "Eventos e metas"}</span>
    </div>
    {available ? <>
      <p className="text-slate-300">A IA escolhe uma frase entre opções com seus números e metas, sem nomes.
        O provedor {provider} pode cobrar por até {commentLimit} consultas, com intervalo mínimo de {commentInterval} s. A autorização termina com a partida.</p>
      <button className="btn-ghost" disabled={busy || (!active && count >= commentLimit)} onClick={async () => {
        setBusy(true);
        try { setError(!await window.ferroAPI.setMatchCommentary(!active)); }
        catch { setError(true); }
        finally { setBusy(false); }
      }}>{active ? "Desligar IA nesta partida" : "Ativar IA nesta partida"}</button>
      {error && <p role="alert" className="text-amber-200">Não foi possível alterar a IA. Confira a partida e o provedor.</p>}
    </> : <p className="text-slate-400">Para usar a seleção opcional de comentários por IA, configure um provedor em Configurações.</p>}
  </section>;
}

const verdictText: Record<PowerVerdict, string> = {
  ahead: "Mais forte",
  even: "Equilibrado",
  behind: "Mais fraco",
};

function signedGold(value: number) {
  const rounded = Math.round(value);
  return (rounded > 0 ? "+" : rounded < 0 ? "−" : "") + Math.abs(rounded).toLocaleString("pt-BR");
}

function TacticalBoard({ tactics }: { tactics: TacticalSnapshot }) {
  return (
    <section className="tactical-board" aria-label="Análise tática ao vivo">
      <div className="tactical-grid">
        <article className="card-glass tactical-card">
          <div className="tactical-card-head">
            <h3>Força e ouro</h3>
            {tactics.laneMatchup && (
              <span className={`tactical-badge tactical-${tactics.laneMatchup.verdict}`}>
                {verdictText[tactics.laneMatchup.verdict]}
              </span>
            )}
          </div>
          {tactics.laneMatchup ? (
            <p className="tactical-main">
              vs {tactics.laneMatchup.opponent}: <strong>{signedGold(tactics.laneMatchup.goldDiff)} ouro</strong>
              {" · "}nv {tactics.laneMatchup.yourLevel}/{tactics.laneMatchup.opponentLevel}
              {" · "}{tactics.laneMatchup.yourItems}/{tactics.laneMatchup.opponentItems} itens
            </p>
          ) : (
            <p className="tactical-muted">Oponente de rota ainda não identificado.</p>
          )}
          <p className="tactical-muted">
            Time: <strong className={`tactical-text-${tactics.teamGold.verdict}`}>{signedGold(tactics.teamGold.goldDiff)} ouro</strong>
            {" · "}{tactics.archetypeLabel}
          </p>
        </article>

        <article className="card-glass tactical-card">
          <div className="tactical-card-head">
            <h3>Jungler inimigo</h3>
            <span className="tactical-muted">{tactics.jungler?.champion ?? "—"}</span>
          </div>
          <p className="tactical-main">{tactics.jungler?.summary ?? "Aguardando identificação da rota da selva."}</p>
          {tactics.threats.length > 0 && (
            <div className="tactical-chips">
              {tactics.threats.map(label => <span key={label} className="tactical-chip">{label}</span>)}
            </div>
          )}
        </article>
      </div>

      <article className="card-glass tactical-card">
        <div className="tactical-card-head">
          <h3>Sugestão para a base</h3>
          <span className="tactical-muted">{tactics.roleLabel}</span>
        </div>
        <p className="tactical-main">{tactics.baseAdvice}</p>
        {tactics.recommended.length > 0 && (
          <ul className="tactical-items">
            {tactics.recommended.map(item => (
              <li key={item.id}>
                <div>
                  <strong>{item.name}</strong>
                  <span className="tactical-muted"> · {item.reason}</span>
                </div>
                <span className={`tactical-price ${item.affordable ? "is-ready" : ""}`}>
                  {item.price.toLocaleString("pt-BR")}g
                  {item.affordable ? " · Compra agora" : ` · Faltam ${item.missingGold.toLocaleString("pt-BR")}g`}
                </span>
              </li>
            ))}
          </ul>
        )}
        {tactics.history.games > 0 && tactics.history.items.length > 0 && (
          <p className="tactical-muted mt-2">
            Seu histórico ({tactics.history.games} {tactics.history.games === 1 ? "jogo" : "jogos"}{tactics.history.scope === "role" ? " nesta rota" : " com o campeão"}):{" "}
            {tactics.history.items.slice(0, 4).map(i => i.name).join(" · ")}
          </p>
        )}
      </article>

      {tactics.alerts.length > 0 && (
        <article className="card-glass tactical-card">
          <h3>Últimas leituras táticas</h3>
          <ul className="tactical-feed">
            {tactics.alerts.map((entry, idx) => (
              <li key={`${entry.kind}-${entry.gameTime}-${idx}`}>
                <span className="tactical-muted">{clock(entry.gameTime)}</span>
                <span>{entry.text}</span>
              </li>
            ))}
          </ul>
        </article>
      )}
    </section>
  );
}

interface PanelProps extends Navigate {
  tactics?: TacticalSnapshot;
  commentary?: CommentaryState;
  source?: EngineState["lastMessageSource"];
  match: Match;
  status: EngineState["status"];
  ttsStatus: EngineState["ttsStatus"];
  lastMessage?: string;
  config: FerroConfig | null;
  onStart: () => void;
}

export function MatchPanel({ match, tactics, commentary, source, status, ttsStatus, lastMessage, config, onNavigate, onStart }: PanelProps) {
  const [suggestPause, setPause] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    setPause(false);
    if (match.phase !== "ended" || !match.recorded) return;
    let active = true;
    window.ferroAPI.listSessions().then(data => {
      if (active && data?.sessions[0]?.outcome === "loss") setPause(data.suggestPause);
    }).catch(() => {});
    return () => { active = false; };
  }, [match.phase, revision]);
  const stats = "stats" in match ? match.stats : null;
  const profile = personality(config?.coach ?? {});
  const inactive = status === "idle" || status === "error";
  const platform = config?.riot?.platform ?? "br1";
  return (
    <div className="live-panel" data-phase={match.phase}>
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">Partida atual</h2>
        <span className="live-status" role="status">{inactive ? "Pausado" : labels[match.phase]}</span>
      </header>
      <div>
        <button onClick={() => onNavigate("messages")} className="text-sm text-teal-200 hover:underline">
          {styles[profile.style].label} · {frequencies[profile.frequency].name}
          {profile.style === "fun" && profile.gossip ? " · Dicas e Fofoca" : ""} ↗
        </button>
      </div>
      <section className="live-banner">
        <div>
          <p className="live-caption">{stats ? `Nível ${stats.level}` : "League of Legends"}</p>
          <h3>{stats?.champion ?? (match.phase === "ended" ? "Partida encerrada" : inactive ? "Painel em pausa" : "Aguardando a partida")}</h3>
          {stats ? (
            <p className="live-clock">{clock(stats.gameTime)} <span>de partida</span></p>
          ) : match.phase === "ended" ? (
            match.recorded
              ? <button className="btn-primary mt-4" onClick={() => onNavigate("match")}>Ver análise da partida →</button>
              : <p>Sem registro local desta partida. Confira a gravação em Configurações.</p>
          ) : inactive ? (
            <button className="btn-primary mt-4" onClick={onStart}>Iniciar acompanhamento</button>
          ) : <p>Entre em uma partida ou no modo de treino. Seus números aparecerão aqui automaticamente.</p>}
        </div>
      </section>

      {match.phase === "interrupted" && <p role="status" className="text-sm text-amber-200">
        Conexão interrompida. Os números mostram a última leitura. Tentando reconectar…
      </p>}

      {match.phase !== "ended" && (
        <dl className="live-counters">
          {[
            ["KDA", stats?.kda, "Abates / mortes / assistências"],
            ["Tropas", stats?.cs, "CS acumulado"],
            ["CS/min", stats?.csPerMinute.toFixed(1).replace(".", ","), "Tropas por minuto"],
            ["Ouro", stats?.gold.toLocaleString("pt-BR"), "Disponível para gastar"],
          ].map(([name, value, caption]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value ?? "—"}</dd>
              <dd>{caption}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-400">
        <span>{match.phase === "ended" ? "A próxima partida será detectada automaticamente." : "Dados locais · Apenas suas estatísticas"}</span>
        {config && match.phase !== "ended" && (
          <button className="text-teal-200 hover:underline" onClick={() => onNavigate("settings")}>
            {!config.coach.tacticalAlerts ? "Avisos de voz desligados" :
              profile.muted ? "Apenas texto · Som desativado em Mensagens" :
              config.tts.volume === 0 ? "Apenas texto · Volume em zero" :
              ttsStatus === "error" ? "Falha de voz · Testar em Configurações" :
              ttsStatus === "speaking" ? "Falando…" :
              "Avisos de voz ativos · " + ({ system: "Windows", piper: "Piper", elevenlabs: "ElevenLabs" })[config.tts.activeProvider]}
          </button>
        )}
        {config && <button className="text-teal-200 hover:underline" onClick={() => onNavigate("settings")}>
          Registro local {config.logging.logSnapshots ? "ativado" : "desativado"} ⚙
        </button>}
      </div>
      {stats && config?.coach.tacticalAlerts && lastMessage && (
        <p className="text-sm text-slate-200" aria-live="polite">
          <span className="text-teal-200">{source === "llm" ? "Escolha da IA" : "Último aviso"} · </span>{lastMessage}
        </p>
      )}
      {match.phase === "live" && tactics && <TacticalBoard tactics={tactics} />}
      {match.phase === "live" && config && <MatchCommentary commentary={commentary} source={source} config={config}/>}
      {match.phase === "ended" && <div className="flex items-center justify-between gap-3">
        {suggestPause && <p role="status" className="text-sm text-amber-200">Três derrotas seguidas. Que tal uma pausa antes da próxima partida?</p>}
        <button className="text-sm text-teal-200 hover:underline" onClick={() => onNavigate("history")}>Ver histórico e metas →</button>
      </div>}
      {match.phase === "ended" && config && (
        !match.hasRiotId ? <p className="text-sm text-slate-400">O jogo não informou seu Riot ID completo para consultar o histórico.</p>
          : config.riot?.hasApiKey ? <RiotReview key={platform} onUpdated={() => refresh(n => n + 1)} platform={platform} onNavigate={onNavigate} />
          : <button className="btn-ghost" onClick={() => onNavigate("settings")}>Configurar chave da Riot para ver histórico</button>
      )}
    </div>
  );
}

export default function CurrentMatch({ onNavigate }: Navigate) {
  const [engine, setEngine] = useState<EngineState>();
  const [config, setConfig] = useState<FerroConfig | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    let request = 0;
    const refresh = async () => {
      const id = ++request;
      try {
        const next = await window.ferroAPI.getEngineStatus();
        if (current && id === request) { setEngine(next); setFailed(false); }
      } catch { if (current && id === request) setFailed(true); }
    };
    const unsubscribe = window.ferroAPI.onEngineEvent(refresh);
    void refresh();
    window.ferroAPI.getConfig().then(value => { if (current) setConfig(value); }).catch(() => {});
    return () => { current = false; unsubscribe(); };
  }, []);

  if (failed) return <p role="alert">Não foi possível ler o estado do aplicativo. Abra a aba novamente.</p>;
  if (!engine) return <p role="status">Carregando painel…</p>;
  return <MatchPanel tactics={engine.tactics} commentary={engine.commentary} source={engine.lastMessageSource} match={engine.currentMatch ?? { phase: "waiting" }} status={engine.status} ttsStatus={engine.ttsStatus} lastMessage={engine.lastMessage} config={config}
    onStart={() => void window.ferroAPI.startEngine().catch(() => setFailed(true))} onNavigate={onNavigate} />;
}
