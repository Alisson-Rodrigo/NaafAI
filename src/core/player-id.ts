export function fullId(p: any): string | undefined {
  if (!p) return;
  const tag = p.riotIdTagLine ?? p.riotIdTagline;
  const id = p.riotId || (p.riotIdGameName && tag
    ? `${p.riotIdGameName}#${tag}` : p.summonerName);
  return typeof id === "string" && /^[^#]+#[^#]+$/.test(id) ? id : undefined;
}
