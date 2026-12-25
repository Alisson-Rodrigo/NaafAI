# NaafAI no Codex

A pasta de trabalho é a raiz do repositório NaafAI. Abra no Codex a pasta que contém este arquivo e `package.json`. No VS Code, você também pode abrir `NaafAI.code-workspace`.

## Qual cópia editar

- Desenvolva o aplicativo em `src/` e os testes em `tests/`. Os cinco módulos do NaafAI estão em `src/core/extra/`.
- A pasta `coach-lol-kit/` preserva o material de origem. O antigo `setup.ps1` criaria outra cópia do aplicativo. Deixe-o como referência.
- A cópia isolada validada no Windows pode continuar guardada. Não copie dela pastas de dependências, configurações pessoais, logs ou executáveis.

## Verificar a incorporação no Windows

A referência é **Node.js 24.24.0**, registrada em `.nvmrc` e `.node-version`. Confirme a versão ativa no mesmo terminal em que executará o npm. Se ainda estiver na série 26, selecione o Node 24 primeiro. Não precisa desinstalar outras versões.

```powershell
node --version
npm.cmd --version
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

O primeiro `npm.cmd ci` reinstala as dependências locais conforme o arquivo de versões. A suíte da fase 5.1 tem 264 testes em 27 arquivos. Um deles é específico do Linux e será ignorado no Windows. Para conferir se a instalação do Electron realmente produziu o executável, rode o comando abaixo na raiz.

```powershell
node -e "const fs = require('node:fs'), exe = require('electron'); if (!fs.existsSync(exe)) throw Error('Electron ausente'); console.log(exe)"
```

Para abrir a interface em desenvolvimento, use `npm.cmd run dev`. A janela do **NaafAI** mostra a raposa e o botão **Configurar voz**. A prévia permite escolher uma voz antes de instalar o Piper. Para conferir a abertura basta chegar à tela de boas-vindas. Teste sem credenciais reais.

### Dados do NaafAI no Windows

- As configurações do Electron ficam em `%APPDATA%\NaafAI\config.json`. Um perfil de teste passado com `--user-data-dir` tem sua própria configuração.
- A pasta `%USERPROFILE%\.naafai` guarda o Piper, as vozes e os registros de partidas. Essa pasta é compartilhada pelos perfis do NaafAI do mesmo usuário do Windows.
- O perfil do F.E.R.R.O e a pasta `.ferroconfig` permanecem intactos. Não há importação automática de credenciais, histórico ou vozes. No primeiro uso da nova identidade é preciso configurar a voz de novo.
- Para conferir o nome e o ícone do programa sem gerar o portátil, rode `npm.cmd run build` e depois `.\node_modules\.bin\electron-builder.cmd --win --dir --publish never`. Abra `dist\win-unpacked\NaafAI.exe` e mantenha a pasta inteira junto do executável.

## Tarefas do VS Code

Em **Terminal → Executar Tarefa**, selecione **NaafAI · Preparar e validar** para a instalação limpa, **NaafAI · Validar** para repetir as verificações ou **NaafAI · Abrir aplicativo** para iniciar o Electron.

## Conferir a fase 01

Na tela **Configurações → Partida e privacidade**, os avisos começam desligados. A opção de registrar a partida é independente. Os avisos ativos usam informações visíveis e regras locais. Piper e a voz do sistema funcionam sem chave de IA. Os testes manuais com um provedor externo e o uso de voz da ElevenLabs podem consumir créditos.

1. Em um perfil de teste, salve uma chave fictícia da Riot. Feche e reabra o aplicativo. O campo deve ficar vazio e marcado como configurado. Substitua a chave e depois remova-a. Confira se o texto fictício não aparece em config.json, eventos ou logs.
2. Se a proteção do sistema estiver indisponível, a gravação de uma nova chave falha. A migração mantém as chaves antigas no arquivo original se não conseguir proteger todas. Nessa situação, os valores antigos em texto aberto ficam bloqueados no aplicativo. Verifique o perfil do Windows antes de tentar outra vez.
3. Com o jogo fechado, confira que o aplicativo aguarda uma partida. Na ferramenta de treino, confirme o reconhecimento da partida e a ausência de avisos. Ligue os avisos com uma voz local e desligue-os novamente. As conexões reais com o LoL e o LCU ainda precisam de validação no Windows.

## Avisos durante a partida

A aba **Partida atual** indica o estado dos avisos, o provedor e o texto da última fala. Confira os controles da fase 5.1 neste guia.

Ao detectar uma partida nos primeiros dois minutos, o NaafAI fala uma saudação. Os demais avisos dependem de eventos como abates, assistências, morte e retorno ao jogo, mudanças de nível, ouro, objetivos e torres. A comparação de tropas depende de leituras próximas de um minuto de distância. Os tempos de objetivos são estimativas baseadas nos intervalos configurados. Eles respeitam os intervalos e categorias ativadas. O aplicativo usa regras locais durante o jogo. A IA externa só é consultada manualmente.

## Conferir a fase 2

1. Abra **Partida atual**. Se o painel estiver pausado, clique em **Iniciar acompanhamento**. Com o jogo fechado, a tela mostra que está aguardando.
2. Entre na ferramenta de treino. Confira campeão, nível, tempo, KDA, tropas, tropas por minuto e ouro. A atualização padrão ocorre a cada cinco segundos. Na reconexão, os números ficam congelados até uma nova leitura ou até a terceira falha consecutiva.
3. Ao terminar, selecione **Ver análise da partida**. A análise local depende do registro em **Configurações → Partida e privacidade**. Os registros incluem as leituras do jogo, com dados dos participantes, e ficam na pasta de logs do perfil.
4. O histórico da Riot é opcional. Depois de uma partida com Riot ID completo e chave configurada, selecione **Consultar histórico**. O servidor padrão é BR1. A consulta retorna até três partidas concluídas no servidor entre os três resultados mais recentes. Uma partida recém-encerrada pode demorar para aparecer.

Para repetir a simulação sem LoL nem chave, execute `npm.cmd test -- tests/current-match.test.ts tests/riot-history.test.ts`. O [plano](PLANO-NaafAI.md) registra os resultados e as pendências.

## Conferir a fase 3

1. Antes de usar as rotas reais, consulte o [registro da integração](INTEGRACAO-RIOT.md). Abra **Seleção** com o cliente aberto. O NaafAI procura a instalação em `RiotClientInstalls.json` e no diretório padrão. Se o cliente estiver fechado, abra-o e clique em **Conectar**.
2. Os campeões visíveis e os banimentos são atualizados a cada três segundos após a leitura anterior. Ao sair da aba, o aplicativo para de consultar a seleção. Se o catálogo falhar, aparecem os números dos campeões.
3. Para obter sugestões, use **Consultar histórico** em **Partida atual** depois de jogar e mantenha o aplicativo aberto. Cada consulta usa até três resultados. Até 20 jogos distintos ficam em memória para a mesma conta e servidor. Sem histórico oficial, ainda é possível visualizar a seleção e conferir as runas de registros locais.
4. Ao escolher um campeão, confira a configuração mais recente dele nos últimos 20 registros locais da sua conta. A prévia depende do nome do campeão no catálogo em português e de dados completos. **Revisar aplicação** não escreve no cliente. **Confirmar e criar página** pede uma nova página e pode ocupar uma vaga livre.
5. Para testar sem cliente ou credenciais, use `npm.cmd test -- tests/selection.test.ts tests/riot-history.test.ts tests/credentials.test.ts`.

## Conferir a fase 4

1. Com o acompanhamento fora de partida, abra **Histórico**. Se só houver treinos, essa lista aparece primeiro. Alterne entre **Partidas** e **Treinos**, filtre por função e clique em uma linha para abrir a análise. A evolução compara até dez sessões recentes do filtro. A taxa de vitórias considera apenas partidas confirmadas desse grupo.
2. Em **Editar metas**, escolha uma função. O padrão é até 4 mortes e pelo menos 7 tropas por minuto. Em **Sem função**, ajuste os treinos ou partidas em que o jogo não informou a posição. Salvar recalcula os indicadores das sessões anteriores. As metas ficam no perfil do aplicativo.
3. Sem uma indicação de vitória ou derrota no evento final, a sessão fica **Sem resultado**. Em **Partida atual → Consultar histórico**, a consulta opcional da Riot pode confirmar a sessão. Uma correspondência ambígua fica sem associação. As confirmações ficam em `%USERPROFILE%\.naafai\logs\game\match-results.json` junto dos registros locais. A pasta de registros é compartilhada entre perfis do mesmo usuário do Windows.
4. A sugestão de pausa considera três derrotas seguidas da mesma conta, em qualquer função. Treinos e cópias não entram na contagem. Vitória ou resultado desconhecido interrompem a sequência.
5. Para repetir os testes sem o cliente nem chaves reais, use `npm.cmd test -- tests/match-history.test.ts tests/credentials.test.ts tests/riot-history.test.ts`.

## Conferir a fase 5.1 · Voz da partida

1. Em **Configurações → Voz da partida**, a linha **Voz salva** identifica o perfil em uso. Selecione **Windows** para conferir as vozes instaladas. As femininas em português do Brasil aparecem primeiro. Também é possível escolher um modelo local do **Piper**.
2. Use **Testar voz** com a mesma frase para comparar os provedores. O Windows e o Piper já instalados funcionam sem internet. A ElevenLabs exige chave e pode cobrar pelo teste. A prévia funciona com os avisos desligados.
3. Para as vozes locais, ajuste a velocidade de 0,8× a 1,2× e o tom em até dois semitons. O Windows trabalha com passos discretos e a duração da fala pode variar um pouco. O volume vale para os três provedores. **Restaurar ajustes** prepara a velocidade original, o tom original e 80% de volume.
4. Clique em **Usar na partida** para salvar e reabra o aplicativo para conferir. Sair da tela descarta a seleção de voz ainda não salva. A chave da ElevenLabs continua com seu próprio controle de gravação.
5. Em **Partida e privacidade**, confira **Avisos táticos**. Salvar a voz mantém essa opção como estava. Com os avisos ativos e volume zero, o último aviso aparece em texto. Se faltar o modelo ao abrir o app, inicie o acompanhamento manualmente em **Partida atual** ou selecione outra voz em **Configurações**.
6. Para conferir a fila de áudio, o volume, a persistência e a continuidade do acompanhamento sem serviços externos, execute `npm.cmd test -- tests/audio-worker.test.ts tests/voice-volume.test.ts tests/voice-list-service.test.ts tests/current-match.test.ts tests/credentials.test.ts`.

## Conferir as fases 5.2 e 5.3 · Personalidade e reações

1. Abra **Mensagens**. No topo, alterne entre **Tryhard** e **For Fun** e ajuste a **Frequência dos avisos** (`Discreta`, `Equilibrada` ou `Frequente`).
2. Em **For Fun**, ative **Dicas e Fofoca** para ouvir comentários nos momentos tranquilos (fora de combate e respeitando o intervalo mínimo da frequência).
3. Use **Som na partida** para silenciar apenas o áudio mantendo o último aviso em texto em **Partida atual**. Use **Ouvir prévia** para testar uma frase sem reativar avisos desligados.
4. Em **Partida atual**, durante uma partida ao vivo com provedor de IA configurado e avisos ativos, use **Ativar IA nesta partida** para permitir até 5 escolhas por índice numérico (sem texto livre da LLM na fila de voz). A autorização termina com a partida.
5. Para validar sem jogo nem serviços externos, execute `npm.cmd test -- tests/personality.test.tsx`.

O [guia original do F.E.R.R.O](REFERENCIA-FERRO.md) foi preservado com outro nome para manter o README do NaafAI. Consulte também os [créditos](THIRD-PARTY-NOTICES.md).
