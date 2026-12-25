# NaafAI e o cliente de League of Legends

## Registro no Portal do Desenvolvedor

O texto abaixo descreve a integração para anexar à aplicação no [Portal do Desenvolvedor](https://developer.riotgames.com/). Ainda não foi enviado. A Riot pede a comunicação do uso das rotas do cliente local e informa que essas rotas podem mudar sem aviso. Consulte a [documentação da League Client API](https://developer.riotgames.com/docs/lol#league-client-api).

## Texto para o registro

NaafAI é um aplicativo de uso pessoal para Windows. A tela Seleção mostra campeões visíveis e banidos e compara opções com os resultados anteriores da própria pessoa. O aplicativo não revela identidades ocultas, não busca perfis de oponentes durante a seleção e não envia comandos de escolha ou banimento. A consulta da seleção acontece apenas com a aba aberta.

| Método e rota local | Finalidade |
| --- | --- |
| `GET /lol-champ-select/v1/session` | Ler a fase, os campeões visíveis, as indisponibilidades e a escolha local. Conferir a sessão antes de uma criação de página. |
| `GET /lol-summoner/v1/current-summoner` | Conferir se o histórico e a configuração de runas pertencem à conta local. |
| `GET /lol-champ-select/v1/pickable-champion-ids` | Restringir as opções de escolha quando a lista estiver disponível. |
| `GET /lol-champ-select/v1/bannable-champion-ids` | Restringir opções de banimento quando a lista estiver disponível. |
| `POST /lol-perks/v1/pages` | Solicitar a criação e ativação de uma nova página a partir de runas já usadas pelo próprio jogador com aquele campeão. Somente após prévia e confirmação explícita. Sem excluir ou substituir páginas. |
| `GET /liveclientdata/allgamedata` | Ler estatísticas e eventos durante a partida, exibir avisos de voz locais e, se o registro estiver ativo, gravar leituras para análise posterior e recuperação das runas do jogador. |

O aplicativo acessa o cliente na máquina do jogador com validação do certificado da Riot. A autenticação local fica no processo principal. A interface recebe a prévia e um código de confirmação de uso único. Uma resposta incerta não causa nova tentativa automática.

Após a partida, o jogador pode solicitar o próprio histórico pela Account-V1 e Match-V5. O Histórico pode associar o resultado e a função a uma sessão local compatível e guardar essa confirmação junto dos registros locais. A tela Seleção reutiliza resultados já consultados, sem montar perfis de terceiros. O Data Dragon fornece versões, nomes de campeões em português e ícones.

## Validação antes do uso real

1. Comunicar as rotas e suas finalidades pelo portal. Não incluir chaves, arquivos de conexão ou registros de partidas.
2. Verificar a leitura em uma seleção de teste. Encerrar o cliente e conferir se a tela interrompe a leitura.
3. Conferir a prévia com um campeão usado antes na mesma conta. Cancelar e verificar que as páginas continuam iguais.
4. Para testar a escrita, reservar um espaço livre. Somente se quiser criar a página, confirmar uma vez e conferir o resultado no cliente. Se faltar confirmação, verificar o cliente antes de qualquer nova tentativa.

Até agora, as chamadas ao cliente da fase 3 foram simuladas. As respostas de sucesso, recusa e perda de conexão foram testadas sem usar credenciais reais.
