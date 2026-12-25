import { useEffect, useState } from "react";
import { checkGoals } from "../../core/extra/goals";
import { defaultGoals, roleLabels, validGoals, type Goals, type LocalHistory, type Role, type SessionRow } from "../../shared/history";
import MatchAnalysis from "./MatchAnalysis";
import "../styles/history.css";

const roles = Object.keys(roleLabels) as Role[];
const results = { win: "Vitória", loss: "Derrota", training: "Treino", unknown: "Sem resultado" };
const date = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const decimal = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const pace = (row: SessionRow) => row.duration > 0 ? row.cs / (row.duration / 60) : null;
const average = (values: number[]) => values.length ? decimal(values.reduce((a, b) => a + b, 0) / values.length) : "—";
const clock = (duration: number) => [Math.floor(duration / 60), Math.floor(duration % 60)].map(n => String(n).padStart(2, "0")).join(":");

function Progress({ rows, training }: { rows: SessionRow[]; training: boolean }) {
  const [farm, setFarm] = useState(true);
  const recent = rows.slice(0, 10).reverse();
  const confirmed = recent.filter(r => r.outcome === "win" || r.outcome === "loss");
  const wins = confirmed.filter(r => r.outcome === "win").length;
  const values = recent.map(r => farm ? pace(r) : r.deaths);
  const max = Math.max(1, ...values.map(n => n ?? 0));
  const points = values.map((n, i) => n === null ? null : ({
    x: values.length === 1 ? 170 : 18 + i * 304 / (values.length - 1), y: 82 - 58 * n / max, n,
  }));
  return <section className="history-progress" aria-label="Evolução">
    <div>
      <h3>Evolução <span>· {recent.length === 1 ? "1 sessão" : "Últimas " + recent.length + " sessões"}</span></h3>
      <dl>
        <div><dt>CS/min médio</dt><dd>{average(recent.map(pace).filter((n): n is number => n !== null))}</dd></div>
        <div><dt>Mortes por jogo</dt><dd>{average(recent.map(r => r.deaths))}</dd></div>
        {training ? <div><dt>Tropas por jogo</dt><dd>{average(recent.map(r => r.cs))}</dd></div> :
          <div><dt>Vitórias</dt><dd title={wins + " de " + confirmed.length + " resultados confirmados"}>
            {confirmed.length ? Math.round(100 * wins / confirmed.length) + "%" : "—"}</dd></div>}
      </dl>
      <p>{training ? "Treinos ficam fora da sequência de derrotas." : confirmed.length + " de " + recent.length + " com resultado confirmado."}</p>
    </div>
    <div className="history-chart">
      <div className="flex items-center justify-between">
        <div>{["CS/min", "Mortes"].map((label, i) => <button key={label} aria-pressed={farm === (i === 0)}
          onClick={() => setFarm(i === 0)}>{label}</button>)}</div>
        <span>Mais recente →</span>
      </div>
      <svg viewBox="0 0 340 92" role="img" aria-label={farm ? "Tropas por minuto por sessão" : "Mortes por sessão"}>
        <defs><linearGradient id="farm-fill" x2="0" y2="1">
          <stop stopColor="#43dfcd" stopOpacity=".28"/><stop offset="1" stopColor="#43dfcd" stopOpacity=".01"/>
        </linearGradient></defs>
        {[24, 53, 82].map(y => <path key={y} d={"M0 " + y + " h340"} stroke="#92caff26" strokeDasharray="3 4"/>)}
        {points.map((point, i) => {
          if (!point) return null;
          const prev = points[i - 1];
          const line = prev ? ["M", prev.x, prev.y, "L", point.x, point.y].join(" ") : "";
          return <g key={recent[i].sessionId}>
            <title>{date.format(recent[i].startedAt)} · {decimal(point.n)}</title>
            {prev && <><path d={line + " V86 H" + prev.x + " Z"} fill="url(#farm-fill)"/>
              <path d={line} stroke="#4bd8c6" strokeWidth="2.3"/></>}
            <circle cx={point.x} cy={point.y} r="4" fill="#8cffe3" stroke="#0b3044" strokeWidth="1.5"/>
            <text x={point.x} y={point.y - 10} textAnchor="middle" fill="#dafafa" fontSize="11">{decimal(point.n)}</text>
          </g>;
        })}
      </svg>
    </div>
  </section>;
}

function GoalEditor({ initial, goals, save, cancel }: {
  initial: Role; goals: LocalHistory["goals"]; save: (role: Role, target: Goals) => void; cancel: () => void;
}) {
  const [role, setRole] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const target = goals[role] ?? defaultGoals;
  return <form className="history-editor" onSubmit={async e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const next = { maxDeaths: Number(form.get("deaths")), minCsPerMin: Number(form.get("farm")) };
    if (!validGoals(next) || busy) return;
    setBusy(true);
    try {
      await window.ferroAPI.setConfig("goals." + role, next);
      save(role, next);
    } catch { setFailed(true); setBusy(false); }
  }}>
    <label>Função<select disabled={busy} className="select-field" value={role} onChange={e => setRole(e.target.value as Role)}>
      {roles.map(r => <option key={r} value={r}>{roleLabels[r]}</option>)}</select></label>
    <label>Máximo de mortes<input key={role + "d"} name="deaths" required className="input-field" type="number" min="0" max="30" defaultValue={target.maxDeaths}/></label>
    <label>Mínimo de CS/min<input key={role + "c"} name="farm" required className="input-field" type="number" min="0" max="20" step="0.1" defaultValue={target.minCsPerMin}/></label>
    <button type="button" className="btn-ghost" disabled={busy} onClick={cancel}>Cancelar</button>
    <button className="btn-primary" disabled={busy}>Salvar metas</button>
    {failed && <p role="alert">Não foi possível salvar as metas. Tente novamente.</p>}
  </form>;
}

export default function History() {
  const [data, setData] = useState<LocalHistory | null>();
  const [failed, setFailed] = useState(false);
  const [practice, setPractice] = useState<boolean>();
  const [role, setRole] = useState<Role | "all">("all");
  const [selected, select] = useState<string>();
  const [editing, edit] = useState(false);
  const [saved, setSaved] = useState("");
  const [limit, setLimit] = useState(20);
  useEffect(() => {
    let version = 0;
    const refresh = async () => {
      const id = ++version;
      try {
        const next = await window.ferroAPI.listSessions();
        if (id === version) { setData(next); setFailed(false); }
      } catch { if (id === version) setFailed(true); }
    };
    const stop = window.ferroAPI.onEngineEvent(event => {
      const type = (event as { type: string }).type;
      if (type === "game_detected") { version++; setData(null); select(undefined); edit(false); }
      if (type === "game_ended" || (event as { status?: string }).status === "idle") void refresh();
    });
    void refresh();
    return () => { version++; stop(); };
  }, []);

  useEffect(() => {
    if (selected) document.querySelector("main")?.scrollTo(0, 0);
  }, [selected]);

  if (failed) return <p role="alert">Não foi possível ler o histórico. Confira a pasta de registros e reabra esta aba.</p>;
  if (data === undefined) return <p role="status">Lendo sessões locais…</p>;
  if (data === null) return <p role="status">O histórico estará disponível quando a partida terminar.</p>;
  if (selected) return <><button className="btn-ghost mb-5" onClick={() => select(undefined)}>← Voltar ao histórico</button>
    <MatchAnalysis sessionId={selected}/></>;

  const training = practice ?? (data.sessions.length > 0 && data.sessions.every(r => r.outcome === "training"));
  const rows = data.sessions.filter(r => (r.outcome === "training") === training && (role === "all" || role === r.role));
  const focus = role === "all" ? rows[0]?.role ?? "UNKNOWN" : role;
  const target = data.goals[focus] ?? defaultGoals;
  const mixed = rows.some(r => r.role !== focus);
  return <div className="history">
    <header>
      <h2>Histórico</h2>
      <div className="history-tabs">{["Partidas", "Treinos"].map((label, i) =>
        <button key={label} aria-pressed={training === (i === 1)} onClick={() => { edit(false); setPractice(i === 1); setLimit(20); setSaved(""); }}>{label}</button>)}</div>
      <select className="select-field" aria-label="Filtrar por função" value={role} onChange={e => { edit(false); setRole(e.target.value as Role | "all"); setLimit(20); setSaved(""); }}>
        <option value="all">Todas as funções</option>
        {roles.map(r => <option key={r} value={r}>{roleLabels[r]}</option>)}
      </select>
    </header>
    {!training && data.suggestPause && <p role="status" className="text-amber-200">Três derrotas seguidas. Que tal uma pausa antes da próxima partida?</p>}
    {rows.length > 0 && <Progress rows={rows} training={training}/>}
    {editing ? <GoalEditor initial={focus} goals={data.goals} cancel={() => edit(false)} save={(r, goals) => {
      setData({ ...data, goals: { ...data.goals, [r]: goals } }); edit(false); setSaved("Metas salvas · " + roleLabels[r]);
    }}/> : <div className="history-goals">
      <strong>Metas</strong>
      <span>{mixed ? "Cada partida usa as metas da função registrada." :
        roleLabels[focus] + "  ·  Até " + target.maxDeaths + " mortes  ·  Pelo menos " + decimal(target.minCsPerMin) + " CS/min"}</span>
      <span role="status">{saved}</span>
      <button onClick={() => { edit(true); setSaved(""); }}>Editar metas</button>
    </div>}
    {rows.length ? <section>
      <div className="history-grid history-labels"><span>Campeão</span><span>Resultado</span><span>Duração</span><span>KDA</span><span>Tropas</span><span>CS/min</span><span>Metas</span></div>
      {rows.slice(0, limit).map(row => {
        const goal = data.goals[row.role] ?? defaultGoals;
        const met = checkGoals({ ...row, minutes: row.duration / 60 }, goal.maxDeaths, goal.minCsPerMin);
        const rate = pace(row);
        return <button key={row.sessionId} className="history-grid history-row" onClick={() => select(row.sessionId)}>
          <span><strong>{row.champion}</strong><small>{date.format(row.startedAt)}</small></span>
          <span data-result={row.outcome}>{results[row.outcome]}<small>{roleLabels[row.role]}{row.official && " · Riot"}</small></span>
          <span>{clock(row.duration)}</span><span>{row.kills} / {row.deaths} / {row.assists}</span><span>{row.cs}</span>
          <span>{rate === null ? "—" : decimal(rate)}</span>
          <span className="history-tags">
            <span data-met={met.deaths} title={"Até " + goal.maxDeaths + " mortes"}>{met.deaths ? "✓" : "×"} Mortes</span>
            <span data-met={met.cs} title={"Pelo menos " + decimal(goal.minCsPerMin) + " CS/min"}>{rate === null ? "–" : met.cs ? "✓" : "×"} CS</span>
          </span><span aria-hidden="true">›</span>
        </button>;
      })}
      {limit < rows.length && <button className="btn-ghost mt-3" onClick={() => setLimit(limit + 20)}>Ver mais sessões</button>}
    </section> : <div className="card-glass p-8 text-center">
      <h3>{training ? "Nenhum treino neste filtro" : "Nenhuma partida neste filtro"}</h3>
      <p className="mt-2">Confira a função selecionada e o registro local em Configurações.</p>
    </div>}
    <footer>
      {data.skipped > 0 && <p role="alert">Arquivos sem leitura válida · {data.skipped}</p>}
      {data.resultsUnavailable && <p role="alert">Algumas confirmações da Riot estão indisponíveis.</p>}
      {data.duplicates > 0 && <p>Registros repetidos agrupados · {data.duplicates}</p>}
      {!training && <p>Para confirmar resultados pela Riot, consulte o histórico em Partida atual após jogar.</p>}
    </footer>
  </div>;
}
