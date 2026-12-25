import { useEffect, useRef, useState } from "react";
import type { Champion, DraftOption, DraftState, RunePreview, RuneResult } from "../../shared/selection";
import "../styles/selection.css";

const phases = {
  planning: "Planejamento", banning: "Banimentos", picking: "Escolhas",
  finalizing: "Preparação final", unknown: "Seleção em andamento",
};

const states = {
  waiting: ["Cliente conectado", "Aguardando a seleção", "Entre em uma seleção de campeões. A tela será atualizada automaticamente."],
  disconnected: ["Desconectado", "Abra o League of Legends", "Quando o cliente estiver aberto, clique em Conectar. A leitura para ao fechar o cliente ou sair desta aba."],
  unavailable: ["Leitura interrompida", "O cliente não respondeu", "Confira se o cliente está aberto e se você entrou na sua conta. Depois, tente conectar novamente."],
  playing: ["Em jogo", "A seleção terminou", "Acompanhe seus números em Partida atual. Volte aqui na próxima seleção."],
};

const results: Record<RuneResult, string> = {
  created: "Página criada. Confira a seleção das runas no cliente.",
  stale: "A seleção mudou ou perdeu a conexão. Confira a nova prévia.",
  busy: "Já existe uma confirmação em andamento.",
  rejected: "O cliente recusou a página. Confira se há espaço livre e se as runas continuam disponíveis.",
  uncertain: "Sem confirmação. Verifique suas páginas no cliente antes de tentar outra alteração.",
};

function Icon({ champion }: { champion: Champion }) {
  const [failed, setFailed] = useState(false);
  return champion.icon && !failed
    ? <img className="pick-icon" src={champion.icon} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <span aria-hidden className="pick-icon">{champion.id}</span>;
}

function Champions({ label, items }: { label: string; items: Champion[] }) {
  return <div className="draft-team">
    <h3>{label}</h3>
    {items.length ? <ul>{items.map((champ, i) =>
      <li key={champ.id + "-" + i}><Icon champion={champ} />{champ.name}</li>)}</ul>
      : <p>Nenhum campeão visível</p>}
  </div>;
}

function Options({ options, bans = false, sample }: { options: DraftOption[]; bans?: boolean; sample: number }) {
  return <section className="draft-block">
    <h3>{bans ? "Opções de banimento" : "Opções de escolha"}</h3>
    {options.length ? <ol>{options.map(({ champion, games, wins }) => (
      <li key={champion.id}>
        <Icon champion={champion} />
        <div><strong>{champion.name}</strong>
          <p>{bans ? `${games - wins} derrotas em ${games} confrontos` :
            games === 1 ? (wins ? "1 vitória em 1 partida" : "1 partida de experiência") :
            `${wins} ${wins === 1 ? "vitória" : "vitórias"} em ${games} partidas`}</p>
        </div>
      </li>
    ))}</ol> : <p className="mt-3">{bans
      ? "É preciso ter perdido mais da metade de pelo menos três jogos contra o mesmo campeão disponível."
      : sample ? "Nenhum campeão do seu histórico está disponível para escolha." : "Suas opções vão aparecer aqui depois da primeira consulta ao histórico."}</p>}
  </section>;
}

type Apply = (ticket: string) => Promise<RuneResult>;

function ConfirmRunes({ page, submit }: { page: RunePreview; submit: Apply }) {
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<RuneResult>();
  const once = useRef(false);
  const [busy, setBusy] = useState(false);
  async function apply() {
    if (!confirm || once.current) return;
    once.current = true;
    setBusy(true);
    try { setResult(await submit(page.ticket)); }
    catch { setResult("uncertain"); }
    finally { setBusy(false); }
  }
  return <>
    <p className="mt-2">{page.primary} · {page.runes.slice(0, 4).join(" · ")}</p>
    <p>{page.secondary} · {page.runes.slice(4).join(" · ")}</p>
    <p>Fragmentos · {page.shards.join(" · ")}</p>
    {result ? (result === "rejected" || result === "stale" ? null : <p role="status" className="mt-3">{results[result]}</p>)
      : confirm ? <div className="mt-4">
        <p>O cliente receberá uma solicitação para criar e ativar “{page.name}”. Isso usa um espaço livre. Nenhuma página será excluída.</p>
        <div className="mt-3 flex gap-3">
          <button className="btn-primary" disabled={busy} onClick={apply}>{busy ? "Enviando…" : "Confirmar e criar página"}</button>
          <button className="btn-ghost" disabled={busy} onClick={() => setConfirm(false)}>Cancelar</button>
        </div>
      </div> : <button className="btn-ghost mt-3" onClick={() => setConfirm(true)}>Revisar aplicação</button>}
  </>;
}

function Board({ state, submit }: { submit: Apply; state: Extract<DraftState, { status: "selecting" }> }) {
  return <>
    <section className="draft-block draft-teams">
      <Champions label="Sua equipe" items={state.allies} />
      <Champions label="Adversários" items={state.enemies} />
      <Champions label="Banidos" items={state.bans} />
    </section>
    {!state.catalogAvailable && <p role="status">Data Dragon indisponível. Os números identificam os campeões. A prévia de runas requer o catálogo.</p>}
    <section className="draft-block draft-runes">
      <h3>{state.me ? "Runas de " + state.me.name : "Prévia de runas"}</h3>
      {state.runes ? <ConfirmRunes key={state.runes.ticket} page={state.runes} submit={submit} />
        : <p className="mt-2" role="status">{state.runeStatus === "created" || state.runeStatus === "uncertain" ? results[state.runeStatus] :
          !state.me ? "Confirme seu campeão no cliente para conferir a última página usada com ele." :
          "Sem página compatível. A prévia usa os últimos 20 registros locais da sua conta e exige uma seleção identificada."}</p>}
    </section>
    <div className="draft-sample">
      <h3>Seu histórico</h3>
      <p>{state.sample ? state.sample + (state.sample === 1 ? " partida consultada" : " partidas consultadas") :
        "Após o jogo, use Consultar histórico em Partida atual. É preciso configurar a chave da Riot."}</p>
    </div>
    <div className="draft-options">
      <Options options={state.picks} sample={state.sample} />
      <Options options={state.banOptions} sample={state.sample} bans />
    </div>
    <p className="draft-note">Histórico desta execução · Escolhas e banimentos manuais no cliente</p>
  </>;
}

export default function Selection() {
  const [state, setState] = useState<DraftState>();
  const [retry, setRetry] = useState(0);
  const sending = useRef(false);
  const revision = useRef(0);
  const [feedback, setFeedback] = useState<RuneResult>();
  const submit: Apply = async ticket => {
    if (sending.current) return "busy";
    sending.current = true;
    revision.current++;
    setFeedback(undefined);
    try {
      const result = await window.ferroAPI.applyRunePage(ticket);
      if (result === "rejected" || result === "stale") setFeedback(result);
      return result;
    } finally { sending.current = false; }
  };
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      if (sending.current) { timer = setTimeout(poll, 1000); return; }
      const current = revision.current;
      try {
        const next = await window.ferroAPI.getSelection();
        if (!active) return;
        if (current !== revision.current) { timer = setTimeout(poll, 3000); return; }
        if (next.status !== "selecting") setFeedback(undefined);
        setState(next);
        if (next.status === "waiting" || next.status === "selecting") timer = setTimeout(poll, 3000);
      } catch { if (active) setState({ status: "unavailable" }); }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
      void window.ferroAPI.closeSelection().catch(() => {});
    };
  }, [retry]);

  return <div className="draft" data-state={state?.status}>
    <header>
      <h2>Seleção</h2>
      <span role="status">{!state ? "Conectando…" : state.status === "selecting" ? phases[state.phase] : states[state.status][0]}</span>
    </header>
    {feedback && <p role="alert">{results[feedback]}</p>}
    {state && (state.status === "selecting" ? <Board state={state} submit={submit} /> :
      <section className="draft-empty">
        <div>
          <h3>{states[state.status][1]}</h3>
          <p>{states[state.status][2]}</p>
          {state.status !== "waiting" && <button className="btn-primary mt-5" onClick={() => {
            setState(undefined); setRetry(r => r + 1);
          }}>Conectar</button>}
        </div>
      </section>)}
    {state && state.status !== "selecting" && <section className="draft-block">
      <h3>Enquanto você escolhe</h3>
      <p className="mt-2">Acompanhe os campeões visíveis e os banimentos. Compare opções do seu histórico e revise as runas que já usou.</p>
      <p className="mt-2">Apenas uma confirmação sua pode criar uma página de runas.</p>
    </section>}
  </div>;
}
