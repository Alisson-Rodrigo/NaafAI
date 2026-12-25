# NaafAI

Coach pessoal de League of Legends para Windows, com voz em português e análise de partidas. O projeto usa Electron, React e TypeScript.

Use Node.js 24.24.0. Na raiz, execute `npm ci` e depois `npm run dev`. Na tela de boas-vindas, selecione **Configurar voz** para escolher uma voz do Piper. O download só começa ao selecionar **Instalar Piper**.

Em **Configurações → Voz da partida**, compare as vozes instaladas do Windows e do Piper, ajuste velocidade, tom e volume e confirme em **Usar na partida**. Os avisos táticos têm um controle independente. A prévia com ElevenLabs é opcional e pode consumir créditos.

Em **Partida atual**, acompanhe seus números sem chave da Riot. Ao terminar, abra **Última Partida** para rever a sessão gravada. A consulta ao histórico oficial é opcional e funciona após a partida.

Em **Histórico**, reveja partidas e treinos, compare as últimas dez sessões e ajuste metas de mortes e tropas por minuto por função. O painel usa os arquivos locais e oferece uma pausa após três derrotas consecutivas confirmadas.

A aba **Seleção** mostra os campeões visíveis, compara opções com seu histórico e permite revisar runas já usadas. A integração com o cliente foi testada em simulação. Consulte as [rotas e pendências de validação](INTEGRACAO-RIOT.md).

Consulte o [guia de desenvolvimento](COMECE-AQUI.md) e o [plano](PLANO-NaafAI.md). Projeto derivado do F.E.R.R.O 1.0.2, de Mickael e ForTech Digital. [Créditos e licenças](THIRD-PARTY-NOTICES.md).
