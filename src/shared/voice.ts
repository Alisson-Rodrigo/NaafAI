export interface VoiceProfile {
  provider: "system" | "piper" | "elevenlabs";
  voice: string;
  speed: number;
  pitch: number;
  volume: number;
}

export function isVoiceProfile(input: unknown): input is VoiceProfile {
  const v = input as Partial<VoiceProfile> | null;
  return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 5 &&
    (v.provider === "system" || v.provider === "piper" || v.provider === "elevenlabs") &&
    typeof v.voice === "string" && !!v.voice.trim() && v.voice.length <= 1024 && !/[\r\n\0]/.test(v.voice) &&
    typeof v.speed === "number" && v.speed >= 0.8 && v.speed <= 1.2 &&
    typeof v.pitch === "number" && Number.isInteger(v.pitch) && Math.abs(v.pitch) <= 2 &&
    typeof v.volume === "number" && v.volume >= 0 && v.volume <= 1;
}
