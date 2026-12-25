import { useState } from "react";
import type { FerroConfig } from "../../../shared/types";
import { styles, frequencies, personality, type Personality } from "../../../shared/personality";
import { LivePersonality } from "../../../core/extra/personality";
import type { GameSnapshot } from "../../../core/types";
import "../../styles/personality.css";

const demo: GameSnapshot = {
  gameTime: 480, activePlayerKda: "3/0/2", activePlayerLevel: 7, activePlayerGold: 1550,
  activePlayerIsDead: false, activePlayerRespawnTimer: 0, activePlayerTeam: "ORDER",
  activePlayerName: "", activePlayerChampion: "", activePlayerPosition: "MIDDLE",
  alliedPlayers: [], enemyPlayers: [], events: [],
};
const examples = [["Abate", "abate pessoal"], ["Assistência", "assistência pessoal"], ["Ouro", "ouro parado alto"]];

export default function PersonalityPanel({ config }: { config: FerroConfig }) {
  const profile = personality(config.coach);
  const [example, setExample] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const fun = profile.style === "fun";
  const cadence = frequencies[profile.frequency];
  const options = fun && profile.gossip ? [...examples, ["Fofoca", "conversa"]] : examples;
  const selected = options[example] ?? options[0];
  const line = new LivePersonality().line(selected[1], demo, profile, config.coach.messageMode, {});
  async function change<K extends keyof Personality>(key: K, value: Personality[K]) {
    setSaving(true);
    setFeedback("");
    try {
      await window.ferroAPI.setConfig("coach." + key, value);
      if (key === "style" || key === "gossip") setExample(0);
    } catch { setFeedback("Não foi possível salvar o ajuste."); }
    finally { setSaving(false); }
  }
  async function preview() {
    setPlaying(true);
    setFeedback("");
    try {
      const result = await window.ferroAPI.testTTS(config.tts.activeProvider, line);
      if (!result.ok) setFeedback(result.error || "Confira a voz em Configurações.");
    } catch { setFeedback("Falha ao reproduzir a prévia."); }
    finally { setPlaying(false); }
  }
  return <section className="personality" aria-label="Personalidade na partida">
    <header>
      <h2>Personalidade</h2>
      <span>{!config.coach.tacticalAlerts ? "Avisos desligados" :
        profile.muted || !config.tts.volume ? "Apenas texto" : "Voz e texto"}</span>
    </header>
    <div className="personality-modes">
      {(Object.keys(styles) as Personality["style"][]).map(key =>
        <button key={key} disabled={saving} aria-pressed={profile.style === key} onClick={() => change("style", key)}>
          <strong>{styles[key].label}</strong>
          <span>{styles[key].description}</span>
        </button>)}
    </div>
    <div className="personality-options">
      <div>
        <h3>Frequência dos avisos</h3>
        <div className="personality-frequency">
          {(Object.keys(frequencies) as Personality["frequency"][]).map(key =>
            <button key={key} disabled={saving} aria-pressed={profile.frequency === key}
              onClick={() => change("frequency", key)}>{frequencies[key].name}</button>)}
        </div>
        <p>Intervalo mínimo de {cadence.gap} s entre falas. Cada tipo de aviso também respeita seu próprio intervalo.</p>
        <label><span>Som na partida</span>
          <button className="toggle-track" role="switch" aria-label="Som na partida" disabled={saving}
            aria-checked={!profile.muted} onClick={() => change("muted", !profile.muted)}><span className="toggle-thumb"/></button>
        </label>
        {fun && <><label><span>Dicas e Fofoca</span>
          <button className="toggle-track" role="switch" aria-label="Dicas e Fofoca" disabled={saving}
            aria-checked={profile.gossip} onClick={() => change("gossip", !profile.gossip)}><span className="toggle-thumb"/></button>
        </label>
        <p>Comentários nos momentos tranquilos, com pelo menos {cadence.chatter} s entre eles. Requer Placar e partida.</p></>}
      </div>
      <div className="personality-sample">
        <div>
          <h3>Prévia</h3>
          <select className="select-field" aria-label="Evento da prévia" value={options.indexOf(selected)}
            onChange={e => { setExample(Number(e.target.value)); setFeedback(""); }}>
            {options.map(([label], i) => <option key={label} value={i}>{label}</option>)}
          </select>
        </div>
        <blockquote>{line}</blockquote>
        <button className="btn-ghost" onClick={preview} disabled={playing}>
          {playing ? "Reproduzindo…" : "Ouvir prévia"}
        </button>
        {config.tts.activeProvider === "elevenlabs" && <p>A prévia e os avisos podem consumir créditos da ElevenLabs.</p>}
      </div>
    </div>
    {!config.coach.tacticalAlerts && <p>Ative Avisos táticos em Configurações para receber comentários durante o jogo.</p>}
    {feedback && <p role="alert">{feedback}</p>}
  </section>;
}
