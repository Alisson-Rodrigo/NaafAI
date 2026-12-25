import { windowsAudio } from "./windows-audio";
import { piperWorker } from "./audio-worker";
import { tmpdir } from "node:os";
import path from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import https from "node:https";

import say from "say";

import { settings } from "./config";
import type { CoreSettings, SpeakResult } from "./types";

const PHONETIC_MAP: Array<[RegExp, string]> = [
  [/\bmid\b/gi, "mídi"],
  [/\bbuild\b/gi, "bíudi"],
  [/\bbuilds\b/gi, "bíudis"],
  [/\bpowerspike\b/gi, "páuer espáique"],
  [/\bpowerspikes\b/gi, "páuer espáiques"],
  [/\bside\b/gi, "sáide"],
  [/\bsidelane\b/gi, "sáide lêine"],
  [/\btop\b/gi, "tópi"],
  [/\bbot\b/gi, "bóti"],
  [/\bjungle\b/gi, "djângou"],
  [/\bjungler\b/gi, "djânglêr"],
  [/\bgank\b/gi, "guénqui"],
  [/\bganks\b/gi, "guénquis"],
  [/\bsplit\b/gi, "esplíti"],
  [/\bpush\b/gi, "púchi"],
  [/\bpushar\b/gi, "puchar"],
  [/\bresetar\b/gi, "rêssetar"],
  [/\breset\b/gi, "rêsseti"],
  [/\bfeed\b/gi, "fídi"],
  [/\bfed\b/gi, "fédi"],
  [/\bfreeze\b/gi, "frízi"],
  [/\broam\b/gi, "rôumi"],
  [/\broaming\b/gi, "rôumingui"],
  [/\bback\b/gi, "béqui"],
  [/\blate game\b/gi, "lêiti guêimi"],
  [/\bearly game\b/gi, "érli guêimi"],
  [/\bkill\b/gi, "kíu"],
  [/\bkills\b/gi, "kíus"],
  [/\bshutdown\b/gi, "chatidáuni"],
  [/\bwave\b/gi, "uêivi"],
  [/\bsetup\b/gi, "setápi"],
  [/\bteamfight\b/gi, "tímifáiti"],
  [/\bflash\b/gi, "fléchi"],
  [/\bpoke\b/gi, "pôuqui"],
  [/\bengage\b/gi, "inguêidji"],
  [/\bdisengage\b/gi, "disinguêidji"],
  [/\bstall\b/gi, "estóu"],
];

export function toPhonetic(text: string): string {
  let result = text;
  for (const [pattern, replacement] of PHONETIC_MAP) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

async function playWav(wav: Buffer) {
  const dir = await mkdtemp(path.join(tmpdir(), "naafai-play-"));
  const file = path.join(dir, "audio.wav");
  try {
    await writeFile(file, wav);
    const start = performance.now();
    await windowsAudio({ file });
    return Math.round(performance.now() - start);
  } finally {
    await rm(dir, { force: true, recursive: true }).catch(() => {});
  }
}

const smallNumbers = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove",
  "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const tens = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const hundreds = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

function cardinal(n: number): string {
  if (n < 20) return smallNumbers[n];
  if (n === 100) return "cem";
  const unit = n < 100 ? 10 : n < 1000 ? 100 : 1000;
  const count = Math.floor(n / unit);
  const prefix = unit === 10 ? tens[count] : unit === 100 ? hundreds[count] : count === 1 ? "mil" : cardinal(count) + " mil";
  const rest = n % unit;
  const join = unit === 1000 && rest > 100 && rest % 100 !== 0 ? " " : " e ";
  return rest ? prefix + join + cardinal(rest) : prefix;
}

// Keep digits on screen. The bundled phonemizer can spell them out one by one.
export function spokenPortuguese(text: string): string {
  return text.replace(/\b(\d{1,5})(?:,(\d))?\b/g, (_, whole, decimal) =>
    cardinal(Number(whole)) + (decimal ? " vírgula " + cardinal(Number(decimal)) : ""));
}

// The bundled Windows CLI reads one Unicode code point per phoneme.
// Newer maps also list diphthongs. Keep the original files and individual phoneme IDs.
export function piperConfigForCli(json: string): string | undefined {
  const config = JSON.parse(json);
  const map = config.phoneme_id_map;
  if (!map || config.phoneme_type !== "espeak") return;
  const unsupported = Object.keys(map).filter(key => [...key].length > 1);
  // Prefer the tapped R for consonant clusters such as "três" and "dragão".
  const useTap = config.espeak?.voice === "pt-br" && Array.isArray(map.r) && Array.isArray(map["ɾ"]);
  if (!unsupported.length && !useTap) return;
  if (useTap) map.r = map["ɾ"];
  for (const key of unsupported) delete map[key];
  return JSON.stringify(config);
}

export type VoiceSettings = Pick<CoreSettings, "ttsProvider" | "ttsEnabled" | "ttsVolume" | "ttsVoice" |
  "ttsSpeed" | "ttsPitch" | "piperModelPath" | "piperExecutable" | "piperSpeaker" | "elevenlabsApiKey" | "elevenlabsVoiceId">;

function pitchFactor(cfg: VoiceSettings) {
  return 2 ** ((cfg.ttsPitch ?? 0) / 12);
}

// Local synthesizers sometimes append almost a second of silence per sentence.
// Only trim quiet spans of mono PCM. Leave other formats and metadata untouched.
export function shortenPauses(wav: Buffer): Buffer {
  if (wav.length < 44 || wav.toString("ascii", 8, 16) !== "WAVEfmt " || wav.readUInt16LE(20) !== 1 ||
      wav.readUInt16LE(22) !== 1 || wav.readUInt16LE(34) !== 16) return wav;
  const start = wav.indexOf("data", 36) + 8;
  if (start < 44 || start > wav.length || start + wav.readUInt32LE(start - 4) !== wav.length) return wav;
  const rate = wav.readUInt32LE(24);
  const edge = Math.round(rate * 0.08) * 2;
  const pause = Math.round(rate * 0.16) * 2;
  const parts: Buffer[] = [];
  let cursor = 0;
  let quiet = start;
  for (let i = start; i + 1 < wav.length; i += 2) {
    if (Math.abs(wav.readInt16LE(i)) < 40) continue;
    if (quiet === start && i - quiet > edge) {
      parts.push(wav.subarray(0, start));
      cursor = i - edge;
    } else if (i - quiet > 2 * pause) {
      parts.push(wav.subarray(cursor, quiet + pause));
      cursor = i - pause;
    }
    quiet = i + 2;
  }
  if (quiet === start) throw new Error("A voz gerou silêncio.");
  if (!cursor && quiet + edge >= wav.length) return wav;
  parts.push(wav.subarray(cursor, quiet + edge));
  const result = Buffer.concat(parts);
  result.writeUInt32LE(result.length - 8, 4);
  result.writeUInt32LE(result.length - start, start - 4);
  return result;
}

// PCM pitch shift by up to two semitones. Compensate the duration in the synthesizer.
export function tuneWav(wav: Buffer, factor: number) {
  if (factor === 1) return wav;
  if (wav.length < 44 || wav.toString("ascii", 8, 16) !== "WAVEfmt " || wav.readUInt16LE(20) !== 1) {
    throw new Error("Formato de áudio inválido.");
  }
  const result = Buffer.from(wav);
  const rate = Math.round(wav.readUInt32LE(24) * factor);
  result.writeUInt32LE(rate, 24);
  result.writeUInt32LE(rate * wav.readUInt16LE(32), 28);
  return result;
}

async function generatePiper(text: string, cfg: VoiceSettings, file: string) {
  const { piperModelPath, piperSpeaker, piperExecutable } = cfg;
  if (!piperModelPath) throw new Error("Modelo do Piper não configurado.");
  const config = piperConfigForCli(await readFile(piperModelPath + ".json", "utf8"));
  const args = ["--model", piperModelPath, "--json-input", "--output_dir", tmpdir()];
  const tuned = /pt_BR-(faber|jeff)-medium\.onnx$/i.test(piperModelPath);
  if (tuned) args.push("--noise_scale", "0.55", "--noise_w", "0.38");
  if (tuned || cfg.ttsSpeed !== 1 || cfg.ttsPitch) {
    args.push("--length_scale", ((tuned ? 1.06 : 1) * pitchFactor(cfg) / (cfg.ttsSpeed ?? 1)).toFixed(4));
  }
  if (piperSpeaker >= 0) args.push("--speaker", String(piperSpeaker));
  const key = JSON.stringify([piperExecutable, args, config]);
  if (config) {
    const configFile = file + ".json";
    await writeFile(configFile, config, "utf8");
    args.push("--config", configFile);
  }
  const result = await piperWorker.request(key, piperExecutable, args,
    { text, output_file: file }, path.dirname(piperExecutable));
  if (result !== file) throw new Error("O Piper não confirmou o arquivo de áudio.");
}

export async function renderLocalVoice(text: string, cfg: VoiceSettings): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), "naafai-voice-"));
  const file = path.join(dir, "speech.wav");
  const factor = pitchFactor(cfg);
  const phrase = spokenPortuguese(toPhonetic(text)).replace(/[\r\n]+/g, " ");
  try {
    if (cfg.ttsProvider === "piper") {
      await generatePiper(phrase, cfg, file);
    } else {
      if (!cfg.ttsVoice) throw new Error("Escolha uma voz do Windows.");
      await windowsAudio({
        file, text: phrase.replace(/\babates?\b/gi, word => word.length === 6 ? "abátes" : "abáte"),
        voice: cfg.ttsVoice, volume: 100,
        rate: Math.round(Math.log((cfg.ttsSpeed ?? 1) / factor) / Math.log(1.1)),
      });
    }
    const audio = tuneWav(shortenPauses(await readFile(file)), factor);
    return scaleWavVolume(audio, cfg.ttsVolume);
  } finally {
    await rm(dir, { force: true, recursive: true }).catch(() => {});
  }
}

async function speakLocal(text: string, cfg: VoiceSettings): Promise<SpeakResult> {
  const start = performance.now();
  if (cfg.ttsProvider === "say" && process.platform !== "win32") {
    await new Promise<void>((resolve, reject) => {
      say.speak(toPhonetic(text), cfg.ttsVoice, cfg.ttsSpeed ?? 1, error => {
        if (error) reject(new Error("Falha na voz do sistema."));
        else resolve();
      });
    });
    return { generateMs: 0, playMs: Math.round(performance.now() - start), provider: "say" };
  }
  const wav = await renderLocalVoice(text, cfg);
  const generateMs = Math.round(performance.now() - start);
  const playMs = await playWav(wav);
  return { generateMs, playMs, provider: cfg.ttsProvider };
}

function pcmToWavBuffer(pcmBuffer: Buffer, sampleRate = 16000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function elevenLabsSynthesizePcm(text: string, cfg: VoiceSettings): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    if (!cfg.elevenlabsApiKey) {
      reject(new Error("ELEVENLABS_API_KEY nao configurada."));
      return;
    }
    if (!cfg.elevenlabsVoiceId) {
      reject(new Error("ELEVENLABS_VOICE_ID nao configurada."));
      return;
    }

    const body = JSON.stringify({
      text,
      model_id: "eleven_multilingual_v2",
    });

    const requestUrl = new URL(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.elevenlabsVoiceId)}`);
    requestUrl.searchParams.set("output_format", "pcm_16000");

    const req = https.request(
      requestUrl,
      {
        method: "POST",
        headers: {
          "xi-api-key": cfg.elevenlabsApiKey,
          Accept: "application/octet-stream",
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on("end", () => {
          const out = Buffer.concat(chunks);
          if ((res.statusCode ?? 500) >= 400) {
            reject(new Error("ElevenLabs HTTP " + res.statusCode));
            return;
          }
          resolve(out);
        });
      }
    );

    req.on("error", reject);
    req.setTimeout(20000, () => req.destroy(new Error("Timeout ao chamar ElevenLabs.")));
    req.write(body);
    req.end();
  });
}

async function speakWithElevenLabs(text: string, cfg: VoiceSettings): Promise<SpeakResult> {
  const generateStart = performance.now();
  const pcm = await elevenLabsSynthesizePcm(text, cfg);
  const wavBuffer = pcmToWavBuffer(pcm, 16000);
  const finalWav = scaleWavVolume(wavBuffer, cfg.ttsVolume);
  const generateMs = Math.round(performance.now() - generateStart);

  const playMs = await playWav(finalWav);
  return { generateMs, playMs, provider: "elevenlabs" };
}

export function scaleWavVolume(wavBuffer: Buffer, volume: number): Buffer {
  if (volume >= 0.99) return wavBuffer;
  const result = Buffer.from(wavBuffer);
  const start = result.indexOf("data", 36) + 8;
  if (start < 44) throw new Error("Arquivo de áudio inválido.");
  for (let i = start; i < result.length - 1; i += 2) {
    const sample = result.readInt16LE(i);
    const scaled = Math.round(sample * volume);
    const clamped = Math.max(-32768, Math.min(32767, scaled));
    result.writeInt16LE(clamped, i);
  }
  return result;
}

export async function speak(text: string, options: VoiceSettings = settings): Promise<SpeakResult> {
  const cfg = { ...options };
  if (!cfg.ttsEnabled || cfg.ttsVolume === 0) {
    return { generateMs: 0, playMs: 0, provider: "disabled" };
  }
  const provider = cfg.ttsProvider.toLowerCase();
  if (provider === "piper" || provider === "say") return speakLocal(text, { ...cfg, ttsProvider: provider });
  if (provider === "elevenlabs") return speakWithElevenLabs(toPhonetic(text), cfg);
  if (provider === "auto") {
    try {
      return await speakLocal(text, { ...cfg, ttsProvider: "piper" });
    } catch {
      return speakLocal(text, { ...cfg, ttsProvider: "say" });
    }
  }
  throw new Error("Provedor de voz inválido.");
}
