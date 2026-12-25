import { useEffect, useState } from "react";
import type { VoiceOption } from "../../../shared/types";
import type { VoiceProfile } from "../../../shared/voice";

interface Props {
  provider: Exclude<VoiceProfile["provider"], "elevenlabs">;
  value: string;
  onChange: (voice: string) => void;
}

export default function VoiceSelector({ provider, value, onChange }: Props) {
  const [voices, setVoices] = useState<VoiceOption[]>();
  const windows = provider === "system";
  useEffect(() => {
    let current = true;
    const list = windows ? window.ferroAPI.listSystemVoices() : window.ferroAPI.listPiperVoices();
    list.then(options => { if (current) setVoices(options); }).catch(() => { if (current) setVoices([]); });
    return () => { current = false; };
  }, [windows]);
  const female = voices?.find(v => v.locale === "pt-BR" && v.gender === "Female");
  const found = voices?.some(v => v.id === value);
  return <div className="space-y-2">
    <label className="block text-sm">
      {windows ? "Voz do Windows" : "Modelo do Piper"}
      <select className="select-field mt-2" value={found ? value : ""} disabled={!voices?.length}
        onChange={e => onChange(e.target.value)}>
        {!found && <option value="" disabled>{!voices ? "Carregando…" :
          !voices.length ? "Nenhuma voz instalada" : "Escolha uma voz"}</option>}
        {voices?.map(v => <option key={v.id} value={v.id}>
          {v.name}{v.locale ? " · " + v.locale : ""}{v.gender === "Female" ? " · Feminina" : v.gender === "Male" ? " · Masculina" : ""}
        </option>)}
      </select>
    </label>
    {windows && voices && <p className="text-xs text-slate-300">
      {female ? female.id === value ? "Voz feminina em português do Brasil. Funciona sem internet." :
        <button type="button" onClick={() => onChange(female.id)} className="cursor-pointer text-teal-200 hover:underline">
          Experimentar {female.name} · Feminina em português do Brasil
        </button> : "Nenhuma voz feminina pt-BR encontrada. Confira os pacotes de fala do Windows."}
    </p>}
    {voices && !found && <p className="text-xs text-amber-200">Selecione uma voz disponível. Os avisos continuam acessíveis em texto.</p>}
  </div>;
}
