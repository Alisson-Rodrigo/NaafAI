# NaafAI | Plano de implementação

**Objetivo** — Criar um coach pessoal de League of Legends para Windows, em português, aproveitando o F.E.R.R.O. O primeiro resultado útil será abrir uma partida de teste, acompanhar os próprios números e revisar o desempenho no fim, sem serviço pago obrigatório.

**Situação em 24/12/2026** — O relatório de Windows confirma a fase 00 em cópia isolada. O próximo passo é conferir a incorporação no diretório de trabalho. A fase 01 permanece pendente de autorização.

## 1. O que já temos

A pasta com `package.json` é a raiz do aplicativo. O [guia de abertura](COMECE-AQUI.md) descreve como continuar pelo Codex. Os cinco módulos já estão presentes em `src/core/extra/` e ainda precisam de integração com as telas.

| Parte | O que existe | O que falta |
| --- | --- | --- |
| F.E.R.R.O v1.0.2 | Início, Última Partida, Mensagens, Configurações, registro de sessões, voz e integração opcional com IA | Conferir a execução na pasta de trabalho |
| `riot-api.ts` | Consulta Riot ID, partida, ranque, maestria e histórico. Há fila de requisições e nova tentativa para erro 429 | Ligar à interface, tratar falhas e separar dados próprios dos dados de terceiros |
| `scouting.ts` | Filtra aliados e participantes sem identificador na partida ativa | Adaptar a entrada para partidas encerradas. Um identificador preenchido, sozinho, não prova que o jogador esteja visível |
| `lcu.ts` | Lê o arquivo de conexão do cliente do LoL e realiza pedidos locais | Validar porta, certificado, rotas, respostas e tempo de espera |
| `draft.ts` | Ordena opções de escolha e banimento | Fornecer o histórico do jogador e excluir campeões indisponíveis das duas listas |
| `goals.ts` | Avalia mortes, tropas por minuto e sequência de derrotas | Conectar a resultados válidos e permitir ajustes por função |
| `tests/extra.test.ts` | Três casos de teste com dados simulados | Ampliar a cobertura de limites, erros e privacidade |

Os cinco módulos ficam em `src/core/extra/`. O arquivo `AGENTS.md` define seis fases. A fase 0 separa a instalação das mudanças funcionais. As fases 1 a 6 mantêm a numeração do kit.

## 2. Ordem de execução

| Fase | O que você poderá conferir |
| --- | --- |
| 0 · Base | O F.E.R.R.O abre e os testes distinguem problemas originais de problemas do kit. |
| 1 · Segurança | Você consegue salvar, substituir e apagar uma chave sem vê-la nos registros. |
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
| Repositório de trabalho no computador do usuário | Windows | Confirmar a instalação, o executável e as verificações após incorporar a base |

O relatório do Windows registrou um problema ao instalar o Electron com o Node 26.15.1, mesmo com o npm indicando sucesso. A nova instalação com o Node 24.24.0 funcionou. Essa observação vale para o ambiente testado. Os arquivos de versão do projeto apontam para a versão que funcionou.

- [x] Comparar o [código da base](https://github.com/fortechdigital/F.E.R.R.O/commit/11e5a38ea9a2dab1e62b6f24abf3f5bfe15f5e30) e os oito arquivos em [coach-lol-kit](https://github.com/Alisson-Rodrigo/NaafAI/tree/5c2d8482ef08f9e1485db7756054d7c1d36f5156/coach-lol-kit).
- [x] Preparar os arquivos ausentes na raiz, manter os créditos, incluir o certificado público da Riot e preservar o kit original. O fluxo de publicação do F.E.R.R.O por tags ficou fora desta incorporação.
- [x] Registrar a abertura e o encerramento da cópia isolada no Windows sem chaves ou voz configurada, conforme o relatório recebido.
- [ ] Na pasta de trabalho do Windows, verificar o executável do Electron, o TypeScript, os testes e a compilação conforme [COMECE-AQUI.md](COMECE-AQUI.md). Conferir o estado do Git e preservar mudanças locais.

O Vite emitiu avisos sobre importações estáticas e dinâmicas na base original. A verificação de tipos cobre `src/` e o Vitest executa a suíte de `tests/`. Permanecem sem validação a conexão com o LoL, os provedores reais de voz e IA e a versão portátil.

### Fase 1 · Proteger credenciais e conexões

- [ ] Em `src/main/services/config-service.ts`, proteger as chaves da Riot, IA e voz com `safeStorage` no processo principal do Electron. Prever migração sem perda e impedir gravação em texto aberto se a proteção falhar.
- [ ] Revisar `src/main/ipc/handlers.ts`, `src/main/lib/settings-bridge.ts` e `src/preload/index.ts`. Hoje o fluxo de configuração pode registrar valores parciais e devolver a configuração inteira à interface. A tela só precisa saber se uma chave foi configurada. Validar origem, operação e dados recebidos.
- [ ] Corrigir a validação HTTPS em `src/core/game.ts` e revisar a verificação de identidade desativada em `lcu.ts`. Testar cada serviço local separadamente. Incluir `riotgames.pem` nos recursos da versão Windows. Hoje a configuração de recursos extras inclui apenas o ícone.
- [ ] Criar controle para avisos táticos, desligado por padrão. Manter sem uso os alertas que revelem informação desconhecida ou ditem jogadas, mesmo quando o controle estiver ligado.

**Aceite** — Usar uma chave fictícia reconhecível. Salvar, reiniciar, substituir e apagar. Conferir arquivos, console, respostas e eventos enviados à interface. Verificar certificado inválido, jogo fechado e avisos desligados, inclusive na inicialização automática.

### Fase 2 · Partida atual

- [ ] Reaproveitar `src/main/services/engine.ts` e a Live Client Data API para alimentar a tela. Evitar uma segunda rotina de consulta ao jogo. Usar a Riot API para resolver o Riot ID do próprio jogador e consultar seu histórico, com BR1 e Américas como padrões configuráveis.
- [ ] Reaproveitar os canais tipados em `src/shared/`, os serviços no processo principal e a ponte existente no preload. Registrar a tela em `src/renderer/App.tsx` e `src/renderer/components/layout/TabBar.tsx`.
- [ ] Prever os estados aguardando, em partida, conexão interrompida e encerrada. Tratar chave ausente ou inválida, resposta 404, limite 429 e reconexão. Uma falha breve não deve criar duas partidas.
- [ ] **Ajuste proposto ao kit.** Reservar a análise de adversários para o pós-jogo, somente com informações permitidas e participantes visíveis. A função atual depende de `activeGame()`. Para a revisão, usar o resultado de uma partida concluída por ID. Não consultar ocultos, inferir habilidade por elo calculado ou tratar ausência de maestria como certeza de inexperiência.

**Aceite** — Demonstrar a partida simulada de 20 minutos, queda e retorno de conexão e encerramento. O painel local deve continuar útil sem chave da Riot. Nenhuma consulta a adversários durante a seleção ou a partida.

### Fase 3 · Seleção

- [ ] Começar com o cliente local do LoL (LCU) em modo de leitura. Mostrar a seleção e as indisponibilidades visíveis. Se o cliente fechar, interromper a leitura e mostrar o estado desconectado.
- [ ] Alimentar `draft.ts` com uma amostra do próprio histórico obtida na fase 2. Mostrar até três opções de escolha, número de partidas e motivo. Para banimentos, usar confrontos com ao menos três jogos. Sem amostra, explicar o que falta. Usar o Data Dragon para nomes e ícones dos campeões em português, com texto de reserva se a consulta falhar.
- [ ] Separar a prévia das runas da aplicação. Validar a integração e informar à Riot, pelo Portal do Desenvolvedor, as rotas utilizadas e a finalidade de cada uma. Só enviar uma alteração após clique explícito, com proteção contra clique duplicado e resposta de sucesso ou falha. Nunca automatizar escolhas ou banimentos.

**Aceite** — Seleção incompleta, jogador oculto, campeão já escolhido, histórico vazio e cliente fechado. Conferir com dados simulados que navegar pela tela envia zero alterações e que confirmar uma vez envia no máximo uma.

### Fase 4 · Histórico, metas e evolução

- [ ] Aproveitar as sessões locais em JSONL. O analisador em `src/core/match-analyzer.ts` já lista e lê sessões. Em `src/main/ipc/handlers.ts`, `MATCH_LAST` usa essa lógica, mas `MATCH_LIST` e `MATCH_GET` ainda devolvem resultados vazios. Ligar esses dois canais antes de decidir sobre SQLite.
- [ ] Associar a sessão ao resultado oficial quando disponível, evitar partidas duplicadas e sinalizar resultados desconhecidos. Uma sessão corrompida não pode esconder as demais.
- [ ] Começar com as metas do kit de até 4 mortes e pelo menos 7 tropas por minuto, ajustáveis por função. Oferecer pausa após 3 derrotas consecutivas confirmadas. Tratar o aviso como sugestão, sem diagnosticar o estado emocional do jogador.

**Aceite** — 4 mortes e 140 tropas em 20 minutos cumprem as duas metas. Com 139 tropas, apenas a meta de mortes é cumprida. Duração zero não gera valor infinito. Treino, resultado desconhecido e partida duplicada não contam como derrota. Uma vitória interrompe a sequência.

### Fase 5 · Personalidade e voz

- [ ] Aproveitar o sistema de mensagens, perfis de tom e opções de voz já presentes. Tryhard usa frases curtas. For Fun inclui a opção “Dicas e Fofoca”. Permitir frequência, volume e silêncio.
- [ ] Oferecer uma voz feminina em português do Brasil quando disponível, com prévia. Priorizar voz local e indicar claramente quando um provedor externo for necessário.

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

### Pedido para quando a fase 01 for autorizada

> Implemente somente a fase 1 do NaafAI, seguindo AGENTS.md e este plano. Comece mapeando o fluxo de armazenamento, leitura, eventos e logs antes de mudar os serviços. Use apenas chaves fictícias e testes simulados. Preserve a experiência atual e os créditos. Garanta que chaves e fragmentos de chaves não apareçam nos registros nem retornem à interface. Cubra o armazenamento seguro, os certificados e os controles de avisos com testes. Execute a verificação de tipos, a suíte e a compilação. No fim, explique como validar cada alteração no Windows e pare antes da fase 2.

### Fontes para conferir na implementação

- [F.E.R.R.O v1.0.2](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/readme.md) · [Scripts e empacotamento](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/package.json) · [Versões das dependências](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/package-lock.json)
- [Canais de configuração e histórico](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/src/main/ipc/handlers.ts) · [Leitura da partida](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/src/core/game.ts) · [Análise de sessões](https://github.com/fortechdigital/F.E.R.R.O/blob/11e5a38/src/core/match-analyzer.ts)
- [Riot Games | Política de integridade, casos de uso, cliente local e certificado](https://developer.riotgames.com/docs/lol) · [Portal do desenvolvedor](https://developer.riotgames.com/docs/portal)
- [Electron | safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) · [Segurança e IPC](https://www.electronjs.org/docs/latest/tutorial/security) · [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/)

A proposta de restringir o painel ao vivo aos dados do jogador é uma escolha conservadora para a primeira versão. A Riot não aprova ferramentas que mostrem informações antes desconhecidas daquela sessão ou ditem decisões. Ela também pede que o uso das rotas locais seja informado pelo portal. Antes de habilitar integrações reais, verificar o registro do produto, a chave de uso pessoal, as regras vigentes e a compatibilidade com a versão instalada.
