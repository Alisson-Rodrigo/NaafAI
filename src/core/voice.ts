import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import https from "node:https";

import say from "say";

import { settings } from "./config";
import type { SpeakResult } from "./types";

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

function runProcess(command: string, args: string[], inputText = ""): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    // Set cwd to the directory of the command so DLLs are found
    const cwd = path.dirname(command);
    const spawnOpts: { stdio: ["pipe", "ignore", "pipe"]; cwd?: string } = { stdio: ["pipe", "ignore", "pipe"] };
    if (cwd && cwd !== ".") spawnOpts.cwd = cwd;
    const child = spawn(command, args, { ...spawnOpts, windowsHide: true, timeout: 30000 });

    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(stderr || `${command} saiu com codigo ${code}`));
    });

    child.stdin.on("error", reject);
    child.stdin.end(inputText, "utf8");
  });
}

let playbackPromise = Promise.resolve();

function playWavFile(filePath: string): Promise<number> {
  const playback = playbackPromise.then(async () => {
    const start = performance.now();
    try {
      await runProcess("powershell.exe", [
        "-NoProfile", "-NonInteractive", "-Command",
        "$ErrorActionPreference='Stop'; [Console]::InputEncoding = [Text.Encoding]::UTF8; $wav = New-Object System.Media.SoundPlayer; " +
        "$wav.SoundLocation = [Console]::In.ReadToEnd(); $wav.Load(); $wav.PlaySync()"
      ], filePath);
      return Math.round(performance.now() - start);
    } finally {
      await unlink(filePath).catch(() => {});
    }
  });
  // Propagate failure to this caller without breaking later playback.
  playbackPromise = playback.then(() => {}, () => {});
  return playback;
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

async function speakWithPiper(text: string): Promise<SpeakResult> {
  const { piperModelPath, piperSpeaker, piperExecutable, ttsVolume } = settings;
  if (!piperModelPath) throw new Error("Modelo do Piper não configurado.");
  const config = piperConfigForCli(await readFile(piperModelPath + ".json", "utf8"));
  const dir = await mkdtemp(path.join(tmpdir(), "naafai-voice-"));
  const tempFile = path.join(dir, "voice.wav");
  try {
    const args = ["--model", piperModelPath, "--output_file", tempFile];
    if (/pt_BR-(faber|jeff)-medium\.onnx$/i.test(piperModelPath)) {
      args.push("--length_scale", "1.06", "--noise_scale", "0.55", "--noise_w", "0.38");
    }
    if (config) {
      const configFile = path.join(dir, "voice.json");
      await writeFile(configFile, config, "utf8");
      args.push("--config", configFile);
    }
    if (piperSpeaker >= 0) args.push("--speaker", String(piperSpeaker));
    const start = performance.now();
    await runProcess(piperExecutable, args, spokenPortuguese(text));
    const generateMs = Math.round(performance.now() - start);
    if (ttsVolume < 0.99) {
      await writeFile(tempFile, scaleWavVolume(await readFile(tempFile), ttsVolume));
    }
    const playMs = await playWavFile(tempFile);
    return { generateMs, playMs, provider: "piper" };
  } finally {
    await rm(dir, { force: true, recursive: true }).catch(() => {});
  }
}

async function speakWithSay(text: string): Promise<SpeakResult> {
  const start = performance.now();
  await new Promise<void>((resolve, reject) => {
    say.speak(text, settings.ttsVoice, 1.0, error => {
      if (error) reject(new Error("Falha na voz do sistema."));
      else resolve();
    });
  });
  return { generateMs: 0, playMs: Math.round(performance.now() - start), provider: "say" };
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

function elevenLabsSynthesizePcm(text: string): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    if (!settings.elevenlabsApiKey) {
      reject(new Error("ELEVENLABS_API_KEY nao configurada."));
      return;
    }
    if (!settings.elevenlabsVoiceId) {
      reject(new Error("ELEVENLABS_VOICE_ID nao configurada."));
      return;
    }

    const body = JSON.stringify({
      text,
      model_id: "eleven_multilingual_v2",
    });

    const requestUrl = new URL(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(settings.elevenlabsVoiceId)}`);
    requestUrl.searchParams.set("output_format", "pcm_16000");

    const req = https.request(
      requestUrl,
      {
        method: "POST",
        headers: {
          "xi-api-key": settings.elevenlabsApiKey,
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

async function speakWithElevenLabs(text: string): Promise<SpeakResult> {
  const generateStart = performance.now();
  const pcm = await elevenLabsSynthesizePcm(text);
  const wavBuffer = pcmToWavBuffer(pcm, 16000);
  const tempFile = path.join(tmpdir(), `naafai-elevenlabs-${Date.now()}.wav`);

  const finalWav = settings.ttsVolume < 0.99 ? scaleWavVolume(wavBuffer, settings.ttsVolume) : wavBuffer;
  await writeFile(tempFile, finalWav);
  const generateMs = Math.round(performance.now() - generateStart);

  const playMs = await playWavFile(tempFile);
  return { generateMs, playMs, provider: "elevenlabs" };
}

export function scaleWavVolume(wavBuffer: Buffer, volume: number): Buffer {
  if (volume >= 0.99) return wavBuffer;
  const result = Buffer.from(wavBuffer);
  for (let i = 44; i < result.length - 1; i += 2) {
    const sample = result.readInt16LE(i);
    const scaled = Math.round(sample * volume);
    const clamped = Math.max(-32768, Math.min(32767, scaled));
    result.writeInt16LE(clamped, i);
  }
  return result;
}

export async function speak(text: string): Promise<SpeakResult> {
  if (!settings.ttsEnabled) {
    console.log(`[TTS disabled] ${text}`);
    return { generateMs: 0, playMs: 0, provider: "disabled" };
  }

  const phonetic = toPhonetic(text);
  const provider = settings.ttsProvider.toLowerCase();

  if (provider === "piper") {
    return await speakWithPiper(phonetic);
  }

  if (provider === "say") {
    return await speakWithSay(phonetic);
  }

  if (provider === "elevenlabs") {
    return await speakWithElevenLabs(phonetic);
  }

  if (provider === "auto") {
    try {
      return await speakWithPiper(phonetic);
    } catch {
      return await speakWithSay(phonetic);
    }
  }

  throw new Error(`TTS_PROVIDER invalido: ${settings.ttsProvider}`);
}
