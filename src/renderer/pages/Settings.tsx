import { platforms, regionNames } from "../../shared/match";
import { useEffect, useState } from "react";
import type { FerroConfig } from "../../shared/types";
import APIKeyInput from "../components/settings/APIKeyInput";
import LLMProviderPanel from "../components/settings/LLMProviderPanel";
import TTSProviderPanel from "../components/settings/TTSProviderPanel";

export default function Settings() {
  const [config, setConfig] = useState<FerroConfig | null>(null);

  useEffect(() => {
    window.ferroAPI.getConfig().then((c) => setConfig(c as FerroConfig));
    const unsub = window.ferroAPI.onConfigChanged(() => {
      window.ferroAPI.getConfig().then((c) => setConfig(c as FerroConfig));
    });
    return unsub;
  }, []);

  if (!config) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p style={{ color: "var(--text-muted)" }}>Carregando...</p>
      </div>
    );
  }

  const updateConfig = async (path: string, value: unknown) => {
    await window.ferroAPI.setConfig(path, value);
    setConfig(await window.ferroAPI.getConfig() as FerroConfig);
  };

  return (
    <div className="space-y-10">
      <div>
        <h2 className="text-2xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
          Configurações
        </h2>
        <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Configure sua partida, a Riot API e os provedores de IA e voz.
        </p>
      </div>

      <section className="card-glass space-y-4 p-5">
        <h3 className="text-lg font-semibold">Partida e privacidade</h3>
        <ToggleRow label="Avisos táticos" desc="Desligados por padrão. Você pode ouvir dados visíveis, como seu nível e ouro. O uso de voz da ElevenLabs pode consumir créditos."
          checked={config.coach.tacticalAlerts === true}
          onChange={v => updateConfig("coach.tacticalAlerts", v)} />
        <ToggleRow label="Dicas táticas avançadas (risco)" desc="Desligadas por padrão. Usa apenas dados visíveis no Tab, eventos oficiais, Data Dragon e suas builds locais para avisar aparições do jungler em eventos, vantagem/desvantagem de ouro, ameaças inimigas e o que comprar na base."
          checked={config.coach.advancedTactics === true}
          onChange={v => updateConfig("coach.advancedTactics", v)} />
        {config.credentialsLocked && <p role="alert" className="text-sm text-amber-300">
          Há chaves bloqueadas. Verifique o perfil do Windows antes de substituir qualquer chave antiga.
        </p>}
        <label className="block text-sm">
          Servidor do histórico da Riot
          <select className="select-field mt-2" value={config.riot?.platform ?? "br1"}
            onChange={event => void updateConfig("riot.platform", event.target.value)}>
            {Object.entries(platforms).map(([id, region]) =>
              <option key={id} value={id}>{id.toUpperCase()} · {regionNames[region]}</option>)}
          </select>
        </label>
        <p className="text-sm text-slate-400">A chave é opcional. O painel ao vivo usa apenas os dados locais do jogo.</p>
        <APIKeyInput label="Chave da Riot" configured={!!config.riot?.hasApiKey}
          onChange={value => updateConfig("riot.apiKey", value)} />
      </section>

      <TTSProviderPanel config={config} onUpdate={updateConfig} />
      <LLMProviderPanel config={config} onUpdate={updateConfig} />

      {/* Logging */}
      <section className="space-y-4">
        <h3
          className="text-lg font-semibold"
          style={{ fontFamily: "var(--font-display)", color: "var(--text-primary)" }}
        >
          Logs
        </h3>
        <div className="card-glass space-y-3 p-5">
          <ToggleRow
            label="Salvar snapshots no log"
            desc="Guarda os dados da partida no computador para a análise em Última Partida."
            checked={config.logging.logSnapshots}
            onChange={(v) => updateConfig("logging.logSnapshots", v)}
          />
          <ToggleRow
            label="Salvar payloads da LLM"
            desc="Grava prompts e respostas da IA"
            checked={config.logging.logLlmPayloads}
            onChange={(v) => updateConfig("logging.logLlmPayloads", v)}
          />
        </div>
      </section>
    </div>
  );
}

function ToggleRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>{label}</p>
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>{desc}</p>
      </div>
      <button
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="toggle-track"
      >
        <span className="toggle-thumb" />
      </button>
    </div>
  );
}
