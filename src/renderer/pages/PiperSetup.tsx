import { useState, useEffect, useRef } from "react";
import type { PiperProgress, PiperVoiceOption } from "../../shared/types";
import Brand from "../components/layout/Brand";
import PoweredByBadge from "../components/layout/PoweredByBadge";

interface Props {
  onComplete: () => void;
}

type SetupStep = "intro" | "install";

const PIPER_SAMPLES: Record<string, string> = {
  "faber-medium": "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/pt/pt_BR/faber/medium/samples/speaker_0.mp3?download=true",
  "cadu-medium": "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/pt/pt_BR/cadu/medium/samples/speaker_0.mp3?download=true",
  "jeff-medium": "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/pt/pt_BR/jeff/medium/samples/speaker_0.mp3?download=true",
  "edresson-low": "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/pt/pt_BR/edresson/low/samples/speaker_0.mp3?download=true",
};

export default function PiperSetup({ onComplete }: Props) {
  const [step, setStep] = useState<SetupStep>("intro");
  const [voices, setVoices] = useState<PiperVoiceOption[]>([]);
  const [selected, setSelected] = useState("faber-medium");
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<PiperProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    window.ferroAPI.getAvailablePiperVoices().then((v) => setVoices(v as PiperVoiceOption[]));
    const unsub = window.ferroAPI.onPiperProgress((data) => {
      const p = data as PiperProgress;
      setProgress(p);
      if (p.stage === "error") {
        setError(p.message);
        setInstalling(false);
      }
    });
    return unsub;
  }, [onComplete]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
    };
  }, []);

  const stopPreview = () => {
    previewAudioRef.current?.pause();
    previewAudioRef.current = null;
    setPreviewingVoice(null);
    setPreviewError(null);
  };

  const handleInstall = async () => {
    stopPreview();
    setProgress(null);
    setInstalling(true);
    setError(null);
    const result = (await window.ferroAPI.installPiper(selected)) as { ok: boolean; error?: string };
    if (result.ok) {
      await window.ferroAPI.completeOnboarding();
      setTimeout(onComplete, 800);
      return;
    }
    if (result.error) {
      setError(result.error);
      setInstalling(false);
    }
  };

  const handlePreview = async (voiceId: string) => {
    const sampleUrl = PIPER_SAMPLES[voiceId];
    if (!sampleUrl) {
      setPreviewError("Amostra de áudio indisponível para esta voz.");
      return;
    }

    if (previewAudioRef.current && previewingVoice === voiceId) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
      previewAudioRef.current = null;
      setPreviewingVoice(null);
      return;
    }

    try {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }

      const audio = new Audio(sampleUrl);
      previewAudioRef.current = audio;
      setPreviewError(null);
      setPreviewingVoice(voiceId);
      audio.onended = () => {
        if (previewAudioRef.current === audio) {
          previewAudioRef.current = null;
          setPreviewingVoice(null);
        }
      };
      audio.onerror = () => {
        if (previewAudioRef.current === audio) {
          previewAudioRef.current = null;
          setPreviewingVoice(null);
          setPreviewError("Não foi possível tocar a amostra agora.");
        }
      };
      await audio.play();
    } catch {
      previewAudioRef.current = null;
      setPreviewingVoice(null);
      setPreviewError("Não foi possível tocar a amostra agora.");
    }
  };

  return (
    <main className={`welcome welcome--${step}`}>
      <header><Brand /></header>
      {step === "intro" ? (
        <section className="welcome-copy" aria-labelledby="welcome-title">
          <p className="welcome-kicker">League of Legends</p>
          <h1 id="welcome-title">Seu coach<br />no <span className="brand-accent">Rift.</span></h1>
          <p className="welcome-summary">
            Receba avisos por voz durante a partida e reveja seu desempenho depois do jogo.
          </p>
          <button className="welcome-action" onClick={() => setStep("install")}>
            Configurar voz
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M3 12h17m-7-7 7 7-7 7" />
            </svg>
          </button>
          <p className="welcome-note">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z" /><path d="m8.5 11.5 2.5 2.6 4.7-5" />
            </svg>
            O Piper gera a voz no seu computador.
          </p>
        </section>
      ) : (
        <section className="voice-setup" aria-labelledby="voice-title">
          <h1 id="voice-title">Escolha sua voz</h1>
          <p>Ouça uma amostra em português e instale a voz que preferir.</p>
          <fieldset disabled={installing}>
            <legend className="sr-only">Vozes do Piper</legend>
            {voices.map(voice => (
              <div className="voice-row" key={voice.id}>
                <label>
                  <input type="radio" name="voice" value={voice.id}
                    checked={selected === voice.id} onChange={() => setSelected(voice.id)} />
                  <span>{voice.name}{voice.desc && <small>{voice.desc}</small>}</span>
                  <span className="voice-size">{voice.size}</span>
                </label>
                <button type="button" className="voice-preview"
                  aria-label={`${previewingVoice === voice.id ? "Parar" : "Ouvir"} amostra de ${voice.name}`}
                  onClick={() => void handlePreview(voice.id)}>
                  <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true">
                    <path d={previewingVoice === voice.id ? "M3 3h10v10H3z" : "M3 1l11 7-11 7z"} />
                  </svg>
                  {previewingVoice === voice.id ? "Parar" : "Ouvir"}
                </button>
              </div>
            ))}
          </fieldset>
          {(error || previewError) && <p className="voice-error" role="alert">{error || previewError}</p>}
          {installing ? (
            <div className="voice-progress" role="status">
              <progress max={100} value={progress?.percent} />
              <p>{progress?.message || "Preparando a instalação…"}</p>
            </div>
          ) : (
            <div className="voice-actions">
              <button className="welcome-action" disabled={!voices.some(v => v.id === selected)} onClick={handleInstall}>
                Instalar Piper
              </button>
              <button className="voice-back" onClick={() => {
                stopPreview();
                setError(null);
                setStep("intro");
              }}>Voltar</button>
            </div>
          )}
        </section>
      )}
      <footer>
        <div className="welcome-step">
          <span className="step-track" aria-hidden="true" />
          {step === "intro" ? "1 de 2 · Boas-vindas" : "2 de 2 · Voz local"}
        </div>
        <PoweredByBadge />
      </footer>
    </main>
  );
}
