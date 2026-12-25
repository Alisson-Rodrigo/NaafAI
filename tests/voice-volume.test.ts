import { describe, it, expect, vi } from "vitest";

vi.mock("dotenv/config", () => ({}));
vi.mock("say", () => ({ default: { speak: vi.fn() } }));

describe("scaleWavVolume", () => {
  it("scales PCM samples by volume factor", async () => {
    const { scaleWavVolume } = await import("../src/core/voice.js");
    const header = Buffer.alloc(44);
    header.write("RIFF", 0);
    header.writeUInt32LE(44 + 4 - 8, 4);
    header.write("WAVE", 8);
    header.write("fmt ", 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(16000, 24);
    header.writeUInt32LE(32000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36);
    header.writeUInt32LE(4, 40);

    const pcm = Buffer.alloc(4);
    pcm.writeInt16LE(10000, 0);
    pcm.writeInt16LE(-10000, 2);

    const wav = Buffer.concat([header, pcm]);
    const scaled = scaleWavVolume(wav, 0.5);

    expect(scaled.readInt16LE(44)).toBe(5000);
    expect(scaled.readInt16LE(46)).toBe(-5000);
  });

  it("returns input unchanged when volume is 1.0", async () => {
    const { scaleWavVolume } = await import("../src/core/voice.js");
    const header = Buffer.alloc(44);
    header.write("RIFF", 0);
    header.write("WAVE", 8);
    header.write("fmt ", 12);
    header.write("data", 36);
    header.writeUInt32LE(4, 40);
    const pcm = Buffer.alloc(4);
    pcm.writeInt16LE(10000, 0);
    pcm.writeInt16LE(-10000, 2);
    const wav = Buffer.concat([header, pcm]);

    const result = scaleWavVolume(wav, 1.0);
    expect(result.readInt16LE(44)).toBe(10000);
  });
});

describe("Piper Windows", () => {
  it("retira os cinco ditongos incompatíveis de Jeff da cópia usada pela CLI", async () => {
    const { piperConfigForCli } = await import("../src/core/voice.js");
    const phonemes = { a: [2], ɪ: [5], "𐀀": [6], aɪ: [161], aʊ: [162], ɔɪ: [163], eɪ: [164], oʊ: [165] };
    const original = { phoneme_type: "espeak", phoneme_id_map: phonemes, num_symbols: 256 };
    expect(JSON.parse(piperConfigForCli(JSON.stringify(original))!)).toEqual({
      ...original, phoneme_id_map: { a: [2], ɪ: [5], "𐀀": [6] },
    });
  });

  it("usa o original quando o mapa já é compatível", async () => {
    const { piperConfigForCli } = await import("../src/core/voice.js");
    expect(piperConfigForCli(JSON.stringify({ phoneme_type: "espeak", phoneme_id_map: { a: [2] } }))).toBeUndefined();
  });
});

it("prepares Brazilian Portuguese speech while preserving the written counters", async () => {
  const { spokenPortuguese, piperConfigForCli } = await import("../src/core/voice.js");
  expect(spokenPortuguese("3 abates. Você tem 1747 de ouro. Média de 6,4 por minuto."))
    .toBe("três abates. Você tem mil setecentos e quarenta e sete de ouro. Média de seis vírgula quatro por minuto.");
  expect(spokenPortuguese("100 e 1001")).toBe("cem e mil e um");
  const original = { espeak: { voice: "pt-br" }, phoneme_type: "espeak", phoneme_id_map: { r: [4], "ɾ": [7] } };
  expect(JSON.parse(piperConfigForCli(JSON.stringify(original))!).phoneme_id_map.r).toEqual([7]);
  expect(original.phoneme_id_map.r).toEqual([4]);
});

it("keeps pitch adjustments within the audio header and preserves PCM and the original buffer", async () => {
  const { tuneWav } = await import("../src/core/voice");
  const wav = Buffer.alloc(50);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt32LE(22050, 24);
  wav.writeUInt16LE(2, 32);
  wav.writeInt16LE(2101, 44);
  const high = tuneWav(wav, 2 ** (1 / 12));
  expect(high.readUInt32LE(24)).toBe(23361);
  expect(high.readUInt32LE(28)).toBe(46722);
  expect(high.subarray(44)).toEqual(wav.subarray(44));
  expect(wav.readUInt32LE(24)).toBe(22050);
  expect(tuneWav(wav, 1)).toBe(wav);
  expect(() => tuneWav(Buffer.alloc(2), 1.05)).toThrow();
});

it("mutes all providers before synthesis, including paid requests", async () => {
  const { speak } = await import("../src/core/voice");
  const { settings } = await import("../src/core/config");
  for (const ttsProvider of ["say", "piper", "elevenlabs"]) {
    expect(await speak("Olá", { ...settings, ttsEnabled: true, ttsProvider, ttsVolume: 0 }))
      .toEqual({ generateMs: 0, playMs: 0, provider: "disabled" });
  }
});

it("shortens long silence on Windows without touching words, short pauses or the extended WAV header", async () => {
  const { shortenPauses, scaleWavVolume } = await import("../src/core/voice");
  const pcm = Buffer.alloc(46 + 6000);
  pcm.write("RIFF");
  pcm.writeUInt32LE(pcm.length - 8, 4);
  pcm.write("WAVEfmt ", 8);
  pcm.writeUInt32LE(18, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(1000, 24);
  pcm.writeUInt16LE(16, 34);
  pcm.write("data", 38);
  pcm.writeUInt32LE(pcm.length - 46, 42);
  expect(() => shortenPauses(pcm)).toThrow();
  pcm.writeInt16LE(2000, 1046);
  pcm.writeInt16LE(-2000, 1246);
  pcm.writeInt16LE(3000, 4046);
  const shortened = shortenPauses(pcm);
  expect(shortened.length).toBe(46 + 2 * (80 + 101 + 320 + 1 + 80));
  expect(shortened.readUInt32LE(4)).toBe(shortened.length - 8);
  expect(shortened.readUInt32LE(42)).toBe(shortened.length - 46);
  const scaled = scaleWavVolume(shortened, 0.5);
  expect(scaled.subarray(0, 46)).toEqual(shortened.subarray(0, 46));
  expect(scaled.readInt16LE(206)).toBe(1000);
  expect(scaled.readInt16LE(406)).toBe(-1000);
  expect(scaled.readInt16LE(scaled.length - 162)).toBe(1500);
  expect(shortenPauses(shortened)).toEqual(shortened);
});
