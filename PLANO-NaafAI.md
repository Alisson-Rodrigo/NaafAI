# NaafAI | Plano de implementação

**Objetivo** — Criar um coach pessoal de League of Legends para Windows, em português, aproveitando o F.E.R.R.O. O primeiro resultado útil será abrir uma partida de teste, acompanhar os próprios números e revisar o desempenho no fim, sem serviço pago obrigatório.

**Situação atual** — A fase 5 (5.1, 5.2 e 5.3) passou nas verificações automáticas (`typecheck`, `test` e `build`). A síntese local foi conferida com três vozes na etapa 5.1. A validação dos serviços reais, do áudio em partida e da proteção nativa do Windows continua pendente.

## 1. O que já temos

A pasta com `package.json` é a raiz do aplicativo. O [guia de abertura](COMECE-AQUI.md) descreve como continuar pelo Codex. Os cinco módulos já estão presentes em `src/core/extra/` e alimentam o histórico, as metas e a seleção.

| Parte | O que existe | O que falta |
| --- | --- | --- |
| F.E.R.R.O v1.0.2 | Início, Última Partida, Mensagens, Configurações, registro de sessões, voz e integração opcional com IA | Validar serviços reais em ambiente de teste |
| `riot-api.ts` | Resolve a conta, consulta o histórico e respeita a espera indicada no erro 429 | Validar as respostas reais |
| `scouting.ts` | Resumo de partidas concluídas por ID | Conferir a disponibilidade de dados no pós-jogo real |
| `lcu.ts` | Lê o arquivo de conexão do cliente do LoL e realiza pedidos locais | Conferir a conexão com o cliente aberto no Windows |
| `draft.ts` | Ordena opções de escolha e banimento | Validar as opções com o cliente aberto |
| `goals.ts` | Avalia mortes, tropas por minuto e sequência de derrotas | Conferir a sequência com resultados reais da Riot |
| `tests/extra.test.ts` | Três casos de teste com dados simulados | Ampliar a cobertura de limites, erros e privacidade |

Os cinco módulos ficam em `src/core/extra/`. O arquivo `AGENTS.md` define seis fases. A fase 0 separa a instalação das mudanças funcionais. As fases 1 a 6 mantêm a numeração do kit.

## 2. Ordem de execução

| Fase | O que você poderá conferir |
| --- | --- |
| 0 · Base | O F.E.R.R.O abre e os testes distinguem problemas originais de problemas do kit. |
| 1 · Segurança | Você consegue salvar, substituir e apagar uma chave sem vê-la nos registros. |
| 1.5 · Identidade | O NaafAI abre com marca, ícone e perfil próprios. |
| 2 · Partida atual | Você acompanha seu campeão, tempo, KDA e tropas por minuto e abre a análise ao terminar. |
| 3 · Seleção | Você vê opções com base nas suas partidas e escolhe se deseja aplicar runas. |
| 4 · Evolução | Você compara partidas, acompanha metas e pode receber um lembrete de pausa. |
| 5 · Personalidade | Você escolhe entre Tryhard e For Fun, ouve uma prévia e ajusta a frequência. |
| 6 · Extras | Você revisa um confronto, consulta um resumo semanal e personaliza o aplicativo. |

**Primeira versão para experimentar** — Encerrar a fase 2 e testar o percurso completo com dados simulados. Uma partida de 20 minutos com 140 tropas abatidas deve indicar 7,0 por minuto. Ao encerrar, o painel deve limpar os dados ao vivo e disponibilizar a sessão em Última Partida. O restante pode evoluir depois dessa validação.

### Fase 0 · Registro das verificações

| Etapa | Ambiente | Evidência |
| --- | --- | --- |
| F.E.R.R.O 1.0.2 isolado | Linux, Node 24.24.0 | 173 testes em 18 arquivos, verificação de tipos e compilação aprovadas |
| F.E.R.R.O com os cinco módulos | Linux, Node 24.24.0 | 176 testes em 19 arquivos, verificação de tipos e compilação aprovadas |
| Cópia isolada do NaafAI | Windows, Node 24.24.0 | O relatório do usuário registra 176 testes aprovados, compilação, abertura e encerramento do Electron. A tela inicial mostrou o botão Configurar Piper. |
| Repositório principal, fase 00 | Windows, Node 24.24.0 | 176 testes aprovados em 19 arquivos, tipos, build e abertura do Electron confirmados |

O relatório do Windows registrou um problema ao instalar o Electron com o Node 26.15.1, mesmo com o npm indicando sucesso. A nova instalação com o Node 24.24.0 funcionou. Essa observação vale para o ambiente testado. Os arquivos de versão do projeto apontam para a versão que funcionou.

- [x] Comparar o [código da base](https://github.com/fortechdigital/F.E.R.R.O/commit/11e5a38ea9a2dab1e62b6f24abf3f5bfe15f5e30) e os oito arquivos em [coach-lol-kit](https://github.com/Alisson-Rodrigo/NaafAI/tree/5c2d8482ef08f9e1485db7756054d7c1d36f5156/coach-lol-kit).
- [x] Preparar os arquivos ausentes na raiz, manter os créditos, incluir o certificado público da Riot e preservar o kit original. O fluxo de publicação do F.E.R.R.O por tags ficou fora desta incorporação.
- [x] Registrar a abertura e o encerramento da cópia isolada no Windows sem chaves ou voz configurada, conforme o relatório recebido.
- [x] Na pasta de trabalho do Windows, verificar o executável do Electron, o TypeScript, os testes e a compilação conforme [COMECE-AQUI.md](COMECE-AQUI.md). Conferir o estado do Git e preservar mudanças locais.

O Vite emitiu avisos sobre importações estáticas e dinâmicas na base original. A verificação de tipos cobre `src/` e o Vitest executa a suíte de `tests/`. Permanecem sem validação a conexão com o LoL, os provedores reais de voz e IA e a versão portátil.

### Fase 1 · Proteger credenciais e conexões

- [x] Proteger chaves da Riot, IA e voz no processo principal com safeStorage. Migrar o conjunto de chaves antigas em uma única gravação quando a proteção estiver disponível.
- [x] Restringir a origem e os campos de configuração aceitos por IPC. A interface mostra o estado das chaves e recebe eventos sem valores. Chaves salvas ficam fora das variáveis de ambiente.
- [x] Fixar a raiz da Riot no Live Client e no LCU, validar a identidade local e incluir o certificado no empacotamento. Testar conexões simuladas, jogo fechado, redirecionamentos e raiz incorreta.
- [x] Manter os avisos desligados até a ativação em Configurações. Os avisos da partida usam regras locais e fatos visíveis. A consulta à IA fica disponível por ação manual.
- [ ] Validar a proteção nativa do Windows e os serviços locais do LoL conforme [COMECE-AQUI.md](COMECE-AQUI.md).

**Validação em Linux** — Node 24.24.0, TypeScript e compilação aprovados. A suíte passou em 193 de 193 testes. Os testes usaram credenciais fictícias, armazenamento de teste em disco e simulações do Electron e da rede. A interface compilada passou pela navegação e pelos controles de chaves e avisos em DOM simulado.

### Fase 1.5 · Identidade do NaafAI

- A tela de boas-vindas, a escolha de voz, o painel e a navegação usam a marca da raposa. Os créditos do F.E.R.R.O permanecem no rodapé e nos avisos de terceiros.
- O nome do produto, o identificador do Windows, o ícone, o perfil do Electron e a pasta de vozes e registros são próprios. A troca não migra informações do perfil anterior. Consulte [os caminhos no Windows](COMECE-AQUI.md).
- Validação com Node 24.24.0 no Windows, 194 testes aprovados em 22 arquivos, um teste de Linux ignorado, verificação de tipos e compilação aprovadas.

### Fase 2 · Partida atual

- [x] `src/core/game.ts` e `src/main/services/engine.ts` usam uma única leitura do jogo. A aba mostra campeão, nível, tempo, KDA, tropas, CS/min e ouro sem exigir chave.
- [x] `src/shared/match.ts`, a ponte em `src/preload/index.ts` e os canais em `src/main/ipc/handlers.ts` conectam o painel e o histórico. A tela fica em `src/renderer/pages/CurrentMatch.tsx` e o servidor em `Settings.tsx`.
- [x] Durante duas leituras sem dados, a interface indica reconexão e conserva a última leitura. A terceira encerra a sessão. O evento `GameEnd` encerra imediatamente. Uma interrupção maior pode dividir a partida. O gravador e o analisador em `src/core/` preservam a primeira leitura e o índice do próprio jogador.
- [x] A consulta manual em `src/main/services/riot-history.ts` resolve o Riot ID local após o jogo e busca até três resultados por ID. O servidor padrão é BR1, com região Américas. A revisão em `src/core/extra/scouting.ts` mostra só campeão e KDA dos adversários com identificação visível no resultado oficial, sem consultar perfis ou estimar elo. O serviço trata chave ausente, 401, 403, 404, limite 429 e falha de rede.

**Validação no Windows** — Node.js 24.24.0, `npm run typecheck`, `npm test` e `npm run build` aprovados. Em 24 arquivos, 214 testes passaram e um específico do Linux foi ignorado. Os testes em `tests/current-match.test.ts`, `tests/riot-history.test.ts`, `tests/extra.test.ts` e `tests/credentials.test.ts` usam dados fictícios.

**Demonstração** — A simulação de 140 tropas em 20 minutos indicou 7,0 CS/min. Após duas falhas e o retorno, o motor gravou a partida em uma só sessão. A interface compilada foi conferida em 1084 × 711 e 884 × 561 com a ponte simulada. Ao encerrar, os números saíram do painel e o botão abriu Última Partida. O pacote local para Windows foi gerado sem assinatura. A coleta local funcionou em treino. Ainda falta confirmar a voz em outra partida ao vivo e verificar a Riot API real. Nenhuma credencial real foi usada.

**Correção de voz** — O motor informa se os avisos estão ativados, registra o resultado da saudação e reconhece os avisos de nível 6 e de ouro acumulado. O módulo `src/core/voice.ts` prepara uma configuração temporária compatível com o Piper do Windows e aguarda a reprodução. O teste local de reprodução com Jeff passou ao reprocessar as leituras do treino, sem acessar serviços externos. A voz original foi preservada.

O ajuste de pronúncia do Piper usa números por extenso e ritmo mais pausado com Faber e Jeff. O motor mantém a leitura durante a fala. Os intervalos de repetição começam após o primeiro aviso de cada categoria. A seleção em `src/core/live-alerts.ts` e `src/main/services/engine.ts` combina eventos simultâneos e evita repetir contagens antigas. No teste local com 58 leituras de treino, o Faber gerou 11 falas frente às 3 originais. A reprodução em uma nova partida ao vivo ainda precisa ser conferida.

### Fase 3 · Seleção

- [x] A aba Seleção consulta o cliente local enquanto estiver aberta. Exibe a fase e os campeões visíveis sem expor identidades. Ao fechar o cliente, a tela interrompe a consulta e oferece reconexão manual.
- [x] `src/core/extra/draft.ts` compara até três opções para escolha e banimento. Exclui campeões indisponíveis das duas listas. Para banir, exige pelo menos três confrontos e mais derrotas que vitórias. O histórico mantém até 20 resultados distintos na memória da execução, vinculados à conta e ao servidor. Os nomes e ícones vêm do Data Dragon em português.
- [x] `src/main/services/selection-data.ts` e `selection.ts` recuperam as runas da própria conta e campeão, conferem novamente a sessão e aceitam uma confirmação por prévia. `src/renderer/pages/Selection.tsx` separa revisão, cancelamento e criação. As rotas ficam no processo principal e os canais em `src/shared/` e `src/preload/`.
- [ ] Comunicar as [rotas e finalidades](INTEGRACAO-RIOT.md) à Riot. Validar a leitura e a criação de página em uma seleção real.

**Validação** — Windows, Node.js 24.24.0, TypeScript e build aprovados. A suíte registrou 233 testes aprovados em 25 arquivos e um teste de Linux ignorado. Os testes em `tests/selection.test.ts`, `tests/riot-history.test.ts` e `tests/credentials.test.ts` cobrem amostra vazia, identidades ocultas, indisponibilidades, desconexão, troca de sessão e confirmação duplicada. A interface compilada com cliente simulado fez zero escritas durante navegação e cancelamento e uma única solicitação com confirmação dupla. A leitura do catálogo público e a extração de seis runas e três fragmentos de um registro local foram conferidas. Nenhuma alteração foi enviada ao cliente real.

### Fase 4 · Histórico, metas e evolução

- [x] `src/core/match-analyzer.ts` recupera o último quadro válido por arquivo JSONL, inclusive em registros antigos sem índice do jogador. Os canais `MATCH_LIST`, `MATCH_GET` e `MATCH_LAST` em `src/main/ipc/handlers.ts` disponibilizam as sessões após a partida.
- [x] `src/main/services/match-history.ts` agrupa trechos e cópias. O vencedor depende de GameEnd ou de uma confirmação da consulta manual à Riot. A associação exige a conta, o campeão, o modo quando disponível, horários e duração compatíveis, com tolerância de 90 segundos e correspondência única. O arquivo de confirmações guarda referências de sessão e partida, horário, função e resultado.
- [x] `src/renderer/pages/History.tsx` separa partidas e treinos e mostra a evolução de até dez sessões do filtro. As metas de `src/core/extra/goals.ts` podem ser ajustadas por função. Histórico e Partida atual oferecem uma pausa após três derrotas consecutivas confirmadas da mesma conta.
- [ ] Validar a associação com uma partida normal e uma consulta real à Riot no Windows.

**Validação** — Windows e Node.js 24.24.0. Tipos e build aprovados, 251 testes passaram em 26 arquivos e um teste de Linux foi ignorado. Os testes em `tests/match-history.test.ts` e `tests/credentials.test.ts` incluem limites, arquivos incompletos, cópias, sequência de resultados, metas, bloqueio durante partida e consulta simulada. A leitura local encontrou cinco arquivos de treino e quatro sessões distintas. A interface compilada foi conferida em 1084 × 711 e 884 × 561 com IPC simulado, incluindo navegação, edição, cancelamento e sugestão de pausa.

**Aceite** — 4 mortes e 140 tropas em 20 minutos cumprem as duas metas. Com 139 tropas, apenas a meta de mortes é cumprida. Duração zero não gera valor infinito. Treino, resultado desconhecido e partida duplicada não contam como derrota. Uma vitória interrompe a sequência.

### Fase 5 · Personalidade e voz

#### Fase 5.1 · Voz e clareza

- [x] A tela de voz lista as vozes femininas pt-BR disponíveis no Windows e permite comparar uma mesma frase no Windows, Piper e ElevenLabs. A consulta da ElevenLabs é manual e pode gerar cobrança.
- [x] Velocidade e tom locais, volume para os três provedores e confirmação explícita em **Usar na partida**. O perfil é salvo de uma vez e a prévia não altera as configurações da partida.
- [x] `src/core/voice.ts`, `windows-audio.ts` e `audio-worker.ts` normalizam a pronúncia, encurtam pausas prolongadas e reutilizam os processos de áudio por até 90 segundos de inatividade. `src/main/services/engine.ts` publica o texto antes da reprodução. Silenciar não chama o sintetizador.
- [x] `src/main/ipc/handlers.ts`, `src/shared/voice.ts`, o preload e os componentes de voz em `src/renderer/components/settings/` validam e aplicam os ajustes. O sucesso de uma prévia não ativa os avisos táticos.
- [ ] Conferir a clareza no fone durante um treino, com o áudio do jogo. A qualidade de uma voz depende do modelo instalado. A ElevenLabs foi simulada.

**Validação** — Windows, Node.js 24.24.0, tipos e build aprovados. Em 27 arquivos, 263 testes passaram e um teste exclusivo de Linux foi ignorado. A interface compilada com IPC simulado foi conferida em 1084 × 711 e 884 × 561. Duas prévias produziram zero gravações de configuração e o botão de confirmação produziu uma. A síntese real gerou WAVs com Microsoft Maria Desktop, Faber e Jeff. Com os processos já carregados, o tempo de geração da frase de abate e objetivo foi de 39 a 49 ms para Maria, 430 a 485 ms para Faber e 523 ms para Jeff em uma execução local. São medidas de síntese, sem espera pela próxima leitura do jogo ou pelo dispositivo de áudio.

#### Fases 5.2 e 5.3 · Personalidade, frequência e reações

- [x] 5.2 · `src/shared/personality.ts`, `src/core/extra/personality.ts` e `src/renderer/components/settings/PersonalityPanel.tsx` disponibilizam os modos **Tryhard** e **For Fun**, a opção **Dicas e Fofoca** (exclusiva do For Fun), controle **Som na partida** (mantém o texto visível quando mutado) e prévia sem reativar avisos desligados.
- [x] 5.3 · Frequência configurável (`Discreta` 20 s/180 s, `Equilibrada` 12 s/100 s, `Frequente` 5 s/60 s), rotação de falas sem repetição imediata, chaves de repetição por categoria/evento, reações a sequência de abates, abate + assistência, contagem de retorno na morte, ouro parado e comentário opcional por IA (`src/main/services/live-commentary.ts`) restrito a índices numéricos (`1–9`), com até 5 consultas por partida e intervalo de 90 s.
- [x] Ajustes da revisão da fase 5: Tryhard/For Fun isolados do tom legado `puto`/`meme` no início e em abates (sem palavrão no For Fun), inicialização de `lastAside` ao entrar no meio da partida (evita fofoca instantânea) e notificação de `status_change` na interface quando a consulta de comentário por IA entra em carregamento ou conclui.
- [ ] Conferir em uma partida real no Windows a cadência das falas, **Dicas e Fofoca** e o comentário opcional por IA com provedor configurado.

**Validação** — Windows, `npm run typecheck`, `npm test` e `npm run build` aprovados. Em 28 arquivos, 276 testes passaram e um específico do Linux foi ignorado. Os novos testes em `tests/personality.test.tsx` (13 casos) cobrem padrões, `repetitionKey`, `paceComment`, `observations` sem nomes, reações/variedade, proteção contra fofoca no início no meio da partida, `LiveCommentary`, validação em `config-service`, `PersonalityPanel` e indicadores em `CurrentMatch`.

**Aceite** — O perfil persiste após reiniciar. A falta de uma voz compatível mantém o texto acessível. Alterar o perfil não reativa avisos desligados.

### Fase 6 · Complementos e entrega para Windows

Entregar um item por vez, nesta ordem sugerida. O histórico alimenta as primeiras entregas.

1. Caderno de confrontos, com notas por campeão.
2. Resumo semanal e calendário das partidas.
3. Chat pós-jogo vinculado à sessão selecionada e quiz de revisão.
4. Papéis de parede próprios e ajustes visuais.
5. Gerar o portátil com `npm run build:win` e abrir em um ambiente de teste sem a pasta de desenvolvimento.

**Aceite** — Testar uma semana sem jogos, anotações após reiniciar e funcionamento sem serviços externos. Conferir no portátil os créditos, o certificado, a navegação, a voz disponível e a ausência de chaves embutidas.

## 3. Como conduzir cada etapa com o Codex

Trabalhar em uma fase por vez. Manter Electron, React, TypeScript e Vitest. Preservar funcionalidades e créditos. Usar dados fictícios nos testes. Nunca ler memória do jogo, injetar código, contornar o Vanguard, simular teclado ou mouse nem identificar jogadores ocultos.

Ao encerrar cada fase, registrar o que mudou, os arquivos afetados, os resultados de `npm run typecheck` e `npm test`, o teste manual e as pendências. Se uma verificação não puder ser executada, indicar o motivo. Não publicar o projeto nem avançar automaticamente.

### Fontes para conferir na implementação

- [F.E.R.R.O v1.0.2](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/readme.md) · [Scripts e empacotamento](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/package.json) · [Versões das dependências](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/package-lock.json)
- [Canais de configuração e histórico](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/src/main/ipc/handlers.ts) · [Leitura da partida](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/src/core/game.ts) · [Análise de sessões](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/src/core/match-analyzer.ts)
- [Riot Games | Política de integridade, casos de uso, cliente local e certificado](https://developer.riotgames.com/docs/lol) · [Match-V5](https://developer.riotgames.com/apis#match-v5) · [Portal do desenvolvedor](https://developer.riotgames.com/docs/portal)
- [Electron | safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) · [Segurança e IPC](https://www.electronjs.org/docs/latest/tutorial/security) · [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/)

A proposta de restringir o painel ao vivo aos dados do jogador é uma escolha conservadora para a primeira versão. A Riot não aprova ferramentas que mostrem informações antes desconhecidas daquela sessão ou ditem decisões. Ela também pede que o uso das rotas locais seja informado pelo portal. Antes de habilitar integrações reais, verificar o registro do produto, a chave de uso pessoal, as regras vigentes e a compatibilidade com a versão instalada.
