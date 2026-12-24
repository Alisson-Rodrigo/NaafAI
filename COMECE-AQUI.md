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

O primeiro `npm.cmd ci` reinstala as dependências locais conforme o arquivo de versões. Espere 176 testes em 19 arquivos nesta revisão. Para conferir se a instalação do Electron realmente produziu o executável, rode o comando abaixo na raiz.

```powershell
node -e "const fs = require('node:fs'), exe = require('electron'); if (!fs.existsSync(exe)) throw Error('Electron ausente'); console.log(exe)"
```

Para abrir a interface em desenvolvimento, use `npm.cmd run dev`. No primeiro acesso, a janela ainda exibe **F.E.R.R.O Coach** e **Configurar Piper**. Mantenha o LoL fechado e use um perfil sem credenciais para a verificação. A instalação de voz é opcional para verificar a abertura. A base original e o projeto podem compartilhar configurações se forem executados no mesmo perfil de usuário.

## Tarefas do VS Code

Em **Terminal → Executar Tarefa**, selecione **NaafAI · Preparar e validar** para a instalação limpa, **NaafAI · Validar** para repetir as verificações ou **NaafAI · Abrir aplicativo** para iniciar o Electron.

## Próximo passo

Confira o [plano do projeto](PLANO-NaafAI.md). A validação relatada no Windows ocorreu em uma cópia isolada. Registre a validação da pasta principal separadamente. A fase 01 trata do armazenamento de chaves, das conexões e dos controles de avisos. Mantenha as chaves reais fora do projeto até concluir essa etapa.

O [guia original do F.E.R.R.O](REFERENCIA-FERRO.md) foi preservado com outro nome para manter o README do NaafAI. Consulte também os [créditos](THIRD-PARTY-NOTICES.md).
