import { useState } from "react";

interface Props {
  label: string;
  configured: boolean;
  onChange: (value: string) => Promise<void>;
}

export default function APIKeyInput({ label, configured, onChange }: Props) {
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  async function save(next: string) {
    if (pending) return;
    setPending(true);
    try {
      await onChange(next);
      setDraft("");
      setNotice(next ? "Chave salva." : "Chave removida.");
    } catch {
      setNotice("Não foi possível atualizar a chave. Verifique o armazenamento seguro.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div>
      <div className="mb-1 text-xs text-[var(--text-muted)]">{label} · {configured ? "Configurada" : "Opcional"}</div>
      <div className="flex flex-wrap gap-2">
        <input aria-label={label} type="password" autoComplete="new-password" maxLength={4096}
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg-primary)] px-3 py-2 text-sm"
          placeholder={configured ? "Digite para substituir" : "Cole a chave"}
          disabled={pending} value={draft}
          onChange={event => { setDraft(event.target.value); setNotice(""); }}
          onKeyDown={event => { if (event.key === "Enter" && draft.trim()) void save(draft.trim()); }} />
        <button className="btn-ghost text-sm" disabled={pending || !draft.trim()}
          onClick={() => void save(draft.trim())}>Salvar</button>
        {configured && <button className="btn-ghost text-sm" disabled={pending}
          onClick={() => void save("")}>Remover</button>}
      </div>
      <span role="status" className="text-xs">{notice}</span>
    </div>
  );
}
