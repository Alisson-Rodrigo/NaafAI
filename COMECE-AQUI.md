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

O primeiro `npm.cmd ci` reinstala as dependências locais conforme o arquivo de versões. A suíte da fase 2 tem 215 testes em 24 arquivos. Um deles é específico do Linux e será ignorado no Windows. Para conferir se a instalação do Electron realmente produziu o executável, rode o comando abaixo na raiz.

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

## Conferir a voz na partida

Em **Configurações → Partida e privacidade**, ligue **Avisos táticos**. Na seção de voz, escolha Piper, selecione uma voz instalada e use **Testar voz**. A prévia funciona mesmo com os avisos desligados. A aba **Partida atual** indica o estado dos avisos, o provedor e a última fala. Para comparar as vozes locais, selecione Faber e depois Jeff no Piper e use **Testar voz** com cada uma. Deixe selecionada a voz preferida.

Ao detectar uma partida nos primeiros dois minutos, o NaafAI fala uma saudação. Os demais avisos dependem de eventos como abates, assistências, morte e retorno ao jogo, mudanças de nível, ouro, objetivos e torres. A comparação de tropas depende de leituras próximas de um minuto de distância. Os tempos de objetivos são estimativas baseadas nos intervalos configurados. Eles respeitam os intervalos e categorias ativadas. O aplicativo usa regras locais durante o jogo. A IA externa só é consultada manualmente.

## Conferir a fase 2

1. Abra **Partida atual**. Se o painel estiver pausado, clique em **Iniciar acompanhamento**. Com o jogo fechado, a tela mostra que está aguardando.
2. Entre na ferramenta de treino. Confira campeão, nível, tempo, KDA, tropas, tropas por minuto e ouro. A atualização padrão ocorre a cada cinco segundos. Na reconexão, os números ficam congelados até uma nova leitura ou até a terceira falha consecutiva.
3. Ao terminar, selecione **Ver análise da partida**. A análise local depende do registro em **Configurações → Partida e privacidade**. Os registros incluem as leituras do jogo, com dados dos participantes, e ficam na pasta de logs do perfil.
4. O histórico da Riot é opcional. Depois de uma partida com Riot ID completo e chave configurada, selecione **Consultar histórico**. O servidor padrão é BR1. A consulta retorna até três partidas concluídas no servidor entre os três resultados mais recentes. Uma partida recém-encerrada pode demorar para aparecer.

Para repetir a simulação sem LoL nem chave, execute `npm.cmd test -- tests/current-match.test.ts tests/riot-history.test.ts`. O [plano](PLANO-NaafAI.md) registra os resultados e as pendências.

O [guia original do F.E.R.R.O](REFERENCIA-FERRO.md) foi preservado com outro nome para manter o README do NaafAI. Consulte também os [créditos](THIRD-PARTY-NOTICES.md).
