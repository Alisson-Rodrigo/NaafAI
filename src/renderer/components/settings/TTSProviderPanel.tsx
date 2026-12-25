import type { VoiceProfile } from "../../../shared/voice";
import { useEffect, useRef, useState } from "react";
import type { FerroConfig, StartupState, TTSProviderType, PiperVoiceOption, PiperProgress, VoiceOption } from "../../../shared/types";
import APIKeyInput from "./APIKeyInput";
import VoiceSelector from "./VoiceSelector";

const PROVIDERS: { id: TTSProviderType; name: string; desc: string; badge: string }[] = [
  { id: "piper", name: "Piper", desc: "Modelos locais em português", badge: "Gratuito" },
  { id: "system", name: "Windows", desc: "Vozes instaladas no PC", badge: "Gratuito" },
  { id: "elevenlabs", name: "ElevenLabs", desc: "Voz na nuvem", badge: "Pago" },
];


const examples = [
  ["Abate e objetivo", "Boa, você já tem 3 abates! O dragão nasce em 30 segundos."],
  ["Ouro", "Você tem 1747 de ouro."],
  ["Nível", "Você chegou ao nível 6."],
];

function VoiceSlider({ name, label, value, min, max, step, change }: {
  name: string; label: string; value: number; min: number; max: number; step: number; change: (v: number) => void;
}) {
  return <label className="block">
    <span className="flex justify-between text-sm">{name}<span className="text-teal-200">{label}</span></span>
    <input className="mt-3 w-full cursor-pointer accent-teal-300" type="range" aria-label={name} aria-valuetext={label}
      value={value} min={min} max={max} step={step} onChange={e => change(Number(e.target.value))}/>
  </label>;
}

interface Props {
  config: FerroConfig;
  onUpdate: (path: string, value: unknown) => Promise<void>;
}

export default function TTSProviderPanel({ config, onUpdate }: Props) {
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [showDownload, setShowDownload] = useState(false);
  const [availableVoices, setAvailableVoices] = useState<PiperVoiceOption[]>([]);
  const [installedFiles, setInstalledFiles] = useState<string[]>([]);
  const [downloadingVoice, setDownloadingVoice] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<PiperProgress | null>(null);
  const [voiceKey, setVoiceKey] = useState(0); // force VoiceSelector refresh
  const [elevenVoices, setElevenVoices] = useState<VoiceOption[]>([]);
  const [loadingElevenVoices, setLoadingElevenVoices] = useState(false);
  const [elevenVoicesMessage, setElevenVoicesMessage] = useState<string>("");
  const [startupState, setStartupState] = useState<StartupState | null>(null);
  const voiceRequest = useRef(0);

  const [active, choose] = useState(config.tts.activeProvider);
  const [piper, setPiper] = useState(config.tts.providers.piper.modelPath);
  const [system, setSystem] = useState(config.tts.providers.system.voice);
  const [speed, setSpeed] = useState(config.tts.speed ?? 1);
  const [pitch, setPitch] = useState(config.tts.pitch ?? 0);
  const [volume, setVolume] = useState(config.tts.volume);
  const [example, setExample] = useState(0);
  const [saving, setSaving] = useState(false);
  const [selectedElevenVoiceId, setElevenVoice] = useState(config.tts.providers.elevenlabs.voiceId);
  const draft = {
    provider: active, voice: active === "piper" ? piper : active === "system" ? system : selectedElevenVoiceId, speed, pitch, volume,
  } satisfies VoiceProfile;
  const current = config.tts.activeProvider === "piper"
    ? "Piper · " + (config.tts.providers.piper.modelPath.split(/[\\/]/).pop()?.replace(/^pt_BR-|\.onnx$/gi, "").replaceAll("-", " ") || "Sem modelo")
    : config.tts.activeProvider === "system" ? config.tts.providers.system.voice : "ElevenLabs";
  async function save() {
    setSaving(true);
    try {
      await onUpdate("tts.profile", draft);
      setTestResult({ ok: true, message: "Voz salva para a partida." });
    } catch { setTestResult({ ok: false, message: "Não foi possível salvar. Confira a voz selecionada." }); }
    finally { setSaving(false); }
  }

  const configured = !!config.tts.providers.elevenlabs.hasApiKey;
  const piperNeedsRepair = Boolean(
    startupState &&
    active === "piper" &&
    (!startupState.piperBinaryInstalled || !startupState.piperModelConfigured || !startupState.piperModelExists)
  );

  const friendlyTtsError = (provider: TTSProviderType, rawError?: string): string => {
    const fallback = rawError || "Erro";
    if (provider !== "elevenlabs") return fallback;

    const msg = fallback.toLowerCase();
    if (/subscription_required|current plan|ivc_not_permitted|instantly cloned voices/.test(msg)) {
      return "A voz selecionada exige um plano ElevenLabs com acesso a instantly cloned voices.";
    }
    if (/http\s*401|invalid[_\s-]?api[_\s-]?key|unauthorized/.test(msg)) {
      return "Chave da ElevenLabs inválida. Verifique a API Key e tente novamente.";
    }
    if (/http\s*403|forbidden|permission|permission_denied/.test(msg)) {
      return "Sua chave da ElevenLabs não tem permissão para este recurso de voz.";
    }
    if (/http\s*404|voice[_\s-]?id|voice.+not\s+found/.test(msg)) {
      return "A voz selecionada não foi encontrada. Clique em \"Buscar vozes\" e escolha outra.";
    }
    if (/http\s*429|quota|credit|limit|rate\s*limit|payment/.test(msg)) {
      return "Limite de uso/créditos da ElevenLabs atingido. Verifique seu plano.";
    }
    return `Erro ElevenLabs: ${fallback}`;
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = (await window.ferroAPI.testTTS(active, examples[example][1], draft)) as { ok: boolean; error?: string };
      setTestResult({
        ok: result.ok,
        message: result.ok ? "Voz tocada!" : friendlyTtsError(active, result.error),
      });
    } catch {
      setTestResult({ ok: false, message: "Erro ao testar" });
    }
    setTesting(false);
  };

  const refreshStartupState = async () => {
    const next = (await window.ferroAPI.getStartupState()) as StartupState;
    setStartupState(next);
    return next;
  };

  const loadElevenVoices = async (mode: "manual" | "auto") => {
    if (!configured) {
      setElevenVoices([]);
      setElevenVoicesMessage("Informe sua API Key para carregar as vozes.");
      return;
    }

    const request = ++voiceRequest.current;
    setLoadingElevenVoices(true);
    if (mode === "manual") {
      setElevenVoicesMessage("");
    }

    try {
      const voices = (await window.ferroAPI.listElevenLabsVoices()) as VoiceOption[];
      if (request !== voiceRequest.current) return;
      setElevenVoices(voices);
      if (voices.length === 0) {
        setElevenVoicesMessage("Nenhuma voz retornada pela API.");
      } else {
        setElevenVoicesMessage(
          mode === "manual"
            ? `${voices.length} voz(es) carregada(s).`
            : `${voices.length} voz(es) restaurada(s).`
        );
        const hasSelected = voices.some((v) => v.id === selectedElevenVoiceId);
        if (!hasSelected) {
          setElevenVoice(voices[0].id);
        }
      }
    } catch {
      if (request !== voiceRequest.current) return;
      setElevenVoices([]);
      setElevenVoicesMessage(
        mode === "manual"
          ? "Erro ao buscar vozes no ElevenLabs."
          : "Nao foi possivel restaurar as vozes do ElevenLabs."
      );
    }

    setLoadingElevenVoices(false);
  };

  useEffect(() => {
    setElevenVoices([]);
    setElevenVoicesMessage("");
    setLoadingElevenVoices(false);
    return () => { voiceRequest.current++; };
  }, [active, configured]);

  useEffect(() => {
    void refreshStartupState();
    const unsub = window.ferroAPI.onConfigChanged(() => {
      void refreshStartupState();
    });
    return unsub;
  }, []);

  return (
    <section className="voice-settings space-y-4">
      <h3
        className="text-lg font-semibold"
        style={{ fontFamily: "var(--font-display)", color: "var(--text-primary)" }}
      >
        Voz da partida
      </h3>
      <p className="text-sm text-slate-300">Voz salva · <strong className="text-teal-200">{current}</strong>{!config.coach.tacticalAlerts ? " · Avisos desligados" : config.coach.muted ? " · Som desligado em Mensagens" : ""}</p>

      {/* Provider selection */}
      <div className="grid grid-cols-3 gap-2">
        {PROVIDERS.map((p) => (
          <button
            key={p.id}
            aria-pressed={active === p.id}
            disabled={testing || saving}
            onClick={() => { choose(p.id); setTestResult(null); }}
            className="card-glass px-3 py-3 text-left"
            style={{
              transition: "none",
              borderColor: active === p.id ? "var(--glow-purple)" : undefined,
              boxShadow: active === p.id ? "0 0 12px rgba(124, 91, 245, 0.12)" : undefined,
              cursor: "pointer",
              background: active === p.id ? "var(--bg-elevated)" : undefined,
            }}
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium" style={{ color: active === p.id ? "var(--text-primary)" : "var(--text-secondary)" }}>
                {p.name}
              </p>
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  background: p.badge === "Gratuito" ? "rgba(52, 211, 153, 0.12)" : "rgba(245, 166, 35, 0.12)",
                  color: p.badge === "Gratuito" ? "var(--accent-green)" : "var(--accent-orange)",
                }}
              >
                {p.badge}
              </span>
            </div>
            <p className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
              {p.desc}
            </p>
          </button>
        ))}
      </div>

      {/* Provider config */}
      <div className="voice-options card-glass space-y-4 p-5">
        {active === "piper" && (
          <>
            {piperNeedsRepair && <p className="text-sm text-amber-200">Confira a instalação do Piper e selecione um modelo disponível.</p>}
            <VoiceSelector
              key={voiceKey}
              provider="piper"
              value={piper}
              onChange={v => { setPiper(v); setTestResult(null); }}
            />
            <div>
              <button
                className="btn-ghost text-sm"
                onClick={async () => {
                  if (!showDownload) {
                    const [voices, installed] = await Promise.all([
                      window.ferroAPI.getAvailablePiperVoices() as Promise<PiperVoiceOption[]>,
                      window.ferroAPI.listPiperVoices() as Promise<{ id: string; name: string }[]>,
                    ]);
                    setAvailableVoices(voices);
                    setInstalledFiles(installed.map((v) => v.id));
                  }
                  setShowDownload(!showDownload);
                }}
              >
                {showDownload ? "Fechar" : "Baixar nova voz"}
              </button>

              {showDownload && (
                <div className="mt-3 space-y-2">
                  {availableVoices.map((v) => {
                    const isInstalled = installedFiles.some((f) => f.includes(v.file));
                    return (
                    <div
                      key={v.id}
                      className="flex items-center justify-between rounded-lg px-3 py-2"
                      style={{ background: "var(--bg-void)", border: "1px solid var(--border-subtle)" }}
                    >
                      <div>
                        <span className="text-sm" style={{ color: "var(--text-primary)" }}>{v.name}</span>
                        {v.desc && (
                          <span className="ml-2 text-[10px] font-semibold uppercase" style={{ color: "var(--glow-purple)" }}>
                            {v.desc}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>{v.size}</span>
                        {isInstalled ? (
                          <span className="px-3 py-1 text-xs font-medium" style={{ color: "var(--accent-green)" }}>
                            Instalada
                          </span>
                        ) : (
                        <button
                          className="btn-ghost px-3 py-1 text-xs"
                          disabled={downloadingVoice !== null}
                          onClick={async () => {
                            setDownloadingVoice(v.id);
                            setDownloadProgress(null);
                            const unsub = window.ferroAPI.onPiperProgress((p) => {
                              const prog = p as PiperProgress;
                              setDownloadProgress(prog);
                              if (prog.stage === "done" || prog.stage === "error") {
                                setDownloadingVoice(null);
                                if (prog.stage === "done") {
                                  setShowDownload(false);
                                  setVoiceKey((k) => k + 1);
                                }
                                unsub();
                              }
                            });
                            const result = await window.ferroAPI.installPiper(v.id) as { ok: boolean };
                            if (result.ok) {
                              await refreshStartupState();
                              const installed = await window.ferroAPI.listPiperVoices() as VoiceOption[];
                              setPiper(installed.find(option => option.id.includes(v.file))?.id ?? "");
                            }
                          }}
                        >
                          {downloadingVoice === v.id ? `${downloadProgress?.percent ?? 0}%` : "Baixar"}
                        </button>
                        )}
                      </div>
                    </div>
                    );
                  })}
                  {downloadingVoice && downloadProgress && (
                    <div className="mt-2">
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${downloadProgress.percent}%` }} />
                      </div>
                      <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>{downloadProgress.message}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {active === "elevenlabs" && (
          <>
            <APIKeyInput
              label="ElevenLabs API Key"
              configured={configured}
              onChange={async (value) => {
                await onUpdate("tts.providers.elevenlabs.apiKey", value);
                voiceRequest.current++;
                setLoadingElevenVoices(false);
                setElevenVoices([]);
                setElevenVoicesMessage("");
              }}
            />
            <div>
              <div className="mb-2 flex items-center gap-2">
                <button
                  className="btn-ghost text-sm"
                  disabled={loadingElevenVoices || !configured}
                  onClick={() => void loadElevenVoices("manual")}
                >
                  {loadingElevenVoices ? "Buscando..." : "Buscar vozes"}
                </button>
                {elevenVoicesMessage && (
                  <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {elevenVoicesMessage}
                  </span>
                )}
              </div>

              <label className="mb-1.5 block text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                Voz ElevenLabs
              </label>
              <select
                className="select-field"
                value={selectedElevenVoiceId}
                onChange={e => { setElevenVoice(e.target.value); setTestResult(null); }}
                disabled={loadingElevenVoices || elevenVoices.length === 0}
              >
                {elevenVoices.length === 0 && (
                  <option value="">
                    {selectedElevenVoiceId ? "Voz salva. Clique em Buscar vozes para alterar." : "Clique em \"Buscar vozes\""}
                  </option>
                )}
                {elevenVoices.map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </select>
            </div>
          </>
        )}

        {active === "system" && <VoiceSelector key="system" provider="system" value={system}
          onChange={v => { setSystem(v); setTestResult(null); }}/>}

        <div className="grid gap-5 sm:grid-cols-3">
          {active !== "elevenlabs" && <>
            <VoiceSlider name="Velocidade" label={speed.toFixed(1).replace(".", ",") + "×"} value={speed}
              min={0.8} max={1.2} step={0.1} change={v => { setSpeed(v); setTestResult(null); }}/>
            <VoiceSlider name="Tom" label={["Mais grave", "Grave", "Original", "Agudo", "Mais agudo"][pitch + 2]}
              value={pitch} min={-2} max={2} step={1} change={v => { setPitch(v); setTestResult(null); }}/>
          </>}
          <VoiceSlider name="Volume" label={Math.round(volume * 100) + "%"} value={volume} min={0}
            max={1} step={0.05} change={v => { setVolume(v); setTestResult(null); }}/>
        </div>
        {active !== "elevenlabs" && <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
          <span>{volume === 0 ? "Som desligado. Os avisos aparecem em texto." : "A prévia não muda a voz da partida."}</span>
          <button className="cursor-pointer text-teal-200 hover:underline" onClick={() => {
            setSpeed(1); setPitch(0); setVolume(0.8); setTestResult(null);
          }}>Restaurar ajustes</button>
        </div>}
        <div className="speech-sample rounded-xl bg-slate-950/35 p-4">
          <div className="flex items-center justify-between gap-3">
            <strong className="text-xs uppercase tracking-widest text-teal-200">Prévia</strong>
            <select className="select-field" style={{ width: "auto", padding: "6px 32px 6px 12px" }}
              aria-label="Frase de teste" value={example} onChange={e => { setExample(Number(e.target.value)); setTestResult(null); }}>
              {examples.map(([name], i) => <option value={i} key={name}>{name}</option>)}
            </select>
          </div>
          <p className="my-3 text-sm text-slate-200">{examples[example][1]}</p>
          {active === "elevenlabs" && <p className="mb-3 text-xs text-amber-200">O teste envia esta frase à ElevenLabs e pode consumir créditos.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-ghost" onClick={handleTest} disabled={testing || saving || (!draft.voice || !volume || (active === "elevenlabs" && !configured))}>
              {testing ? "Reproduzindo…" : "Testar voz"}
            </button>
            <button className="btn-primary" style={{ padding: "10px 18px" }} onClick={save}
              disabled={testing || saving || !draft.voice || (active === "elevenlabs" && !configured)}>
              {saving ? "Salvando…" : "Usar na partida"}
            </button>
            {testResult && <span role="status" className="text-sm" style={{ color: testResult.ok ? "var(--accent-green)" : "var(--accent-red)" }}>
              {testResult.message}
            </span>}
          </div>
        </div>
        {active === "elevenlabs" && testResult && !testResult.ok && (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Dica: confirme a API Key, clique em "Buscar vozes" e selecione uma voz válida antes de testar.
          </p>
        )}
      </div>
    </section>
  );
}
