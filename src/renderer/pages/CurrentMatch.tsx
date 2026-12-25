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

function RiotReview({ platform, onNavigate }: Navigate & { platform: Platform }) {
  const [history, setHistory] = useState<HistoryResult>();
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    try {
      setHistory(await window.ferroAPI.getRiotHistory());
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

interface PanelProps extends Navigate {
  match: Match;
  status: EngineState["status"];
  ttsStatus: EngineState["ttsStatus"];
  lastMessage?: string;
  config: FerroConfig | null;
  onStart: () => void;
}

export function MatchPanel({ match, status, ttsStatus, lastMessage, config, onNavigate, onStart }: PanelProps) {
  const stats = "stats" in match ? match.stats : null;
  const inactive = status === "idle" || status === "error";
  const platform = config?.riot?.platform ?? "br1";
  return (
    <div className="live-panel" data-phase={match.phase}>
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">Partida atual</h2>
        <span className="live-status" role="status">{inactive ? "Pausado" : labels[match.phase]}</span>
      </header>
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
          <span className="text-teal-200">Último aviso · </span>{lastMessage}
        </p>
      )}
      {match.phase === "ended" && config && (
        !match.hasRiotId ? <p className="text-sm text-slate-400">O jogo não informou seu Riot ID completo para consultar o histórico.</p>
          : config.riot?.hasApiKey ? <RiotReview key={platform} platform={platform} onNavigate={onNavigate} />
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
  return <MatchPanel match={engine.currentMatch ?? { phase: "waiting" }} status={engine.status} ttsStatus={engine.ttsStatus} lastMessage={engine.lastMessage} config={config}
    onStart={() => void window.ferroAPI.startEngine().catch(() => setFailed(true))} onNavigate={onNavigate} />;
}
