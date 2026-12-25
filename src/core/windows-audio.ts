import { AudioWorker, piperWorker } from "./audio-worker";

type Request = { file: string; text: string; voice: string; rate: number; volume: number } | { file: string };

// The command is fixed. Names, filenames and speech are JSON data, never PowerShell source.
const script = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
$synth = $null
while ($null -ne ($line = [Console]::ReadLine())) {
  try {
    $data = ConvertFrom-Json -InputObject $line
    if ($null -ne $data.text) {
      if (!$synth) {
        Add-Type -AssemblyName System.Speech
        $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
      }
      $synth.SelectVoice($data.voice)
      $synth.Rate = $data.rate
      $synth.Volume = $data.volume
      $synth.SetOutputToWaveFile($data.file)
      try { $synth.Speak($data.text) } finally { $synth.SetOutputToNull() }
    } else {
      $player = New-Object System.Media.SoundPlayer
      try {
        $player.SoundLocation = $data.file
        $player.Load()
        $player.PlaySync()
      } finally { $player.Dispose() }
    }
    [Console]::WriteLine("ok")
  } catch {
    if ($synth) { $synth.Dispose(); $synth = $null }
    [Console]::WriteLine("error")
  }
}
if ($synth) { $synth.Dispose() }
`;

const audio = new AudioWorker();

export function closeWindowsAudio() {
  audio.close();
  piperWorker.close();
}

export async function windowsAudio(data: Request) {
  const result = await audio.request("windows", "powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], data);
  if (result !== "ok") throw new Error("Falha no áudio do Windows.");
}
