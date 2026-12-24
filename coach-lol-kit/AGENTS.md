# Coach de LoL (base: F.E.R.R.O)
## Stack
Electron, React, TypeScript, Vitest. Não usar Python. Uso pessoal.
## Regras
- Manter as funções do F.E.R.R.O; não reescrever o que já funciona.
- Fontes: Riot API, LCU, Live Client Data API, Data Dragon.
- Nunca ler memória, injetar código, contornar o Vanguard ou simular teclado/mouse.
- Nunca identificar jogadores ocultos na seleção. Scouting só após o início (tela de carregamento).
- Segredos com Electron safeStorage; nunca em logs.
- Ao portar para este projeto, manter o crédito em THIRD-PARTY-NOTICES.md.
- Uma fase por vez; terminar com `npm run typecheck` e `npm test` passando.
## Fases
1. safeStorage para as chaves; certificado riotgames.pem no lugar de rejectUnauthorized:false; botão liga/desliga para avisos táticos (marcados como risco).
2. Ligar src/core/extra/riot-api.ts e scouting.ts via IPC; tela "Partida atual".
3. Ligar lcu.ts e draft.ts; tela "Seleção": picks, bans, runas (só ao clicar).
4. Histórico (SQLite ou JSON), painel de evolução, metas (goals.ts), alerta de tilt.
5. Modos Tryhard e For Fun (com "Dicas e Fofoca"), voz feminina pt-BR.
6. Calendário, wallpapers próprios, chat pós-jogo, quiz, caderno de matchups, resumo semanal.
