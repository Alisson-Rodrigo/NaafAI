# Rode na pasta onde está este kit. Requer Git e Node.js 20+.
$ErrorActionPreference = "Stop"
git clone https://github.com/fortechdigital/F.E.R.R.O.git coach
if ($LASTEXITCODE) { throw "Falha no git clone" }
git -C coach checkout 11e5a38
Copy-Item AGENTS.md coach\
Copy-Item -Recurse -Force src\* coach\src\
Copy-Item -Force tests\* coach\tests\
"Base: F.E.R.R.O (https://github.com/fortechdigital/F.E.R.R.O), ForTech Digital. Licenca MIT segundo o README." | Set-Content coach\THIRD-PARTY-NOTICES.md
Invoke-WebRequest https://static.developer.riotgames.com/docs/lol/riotgames.pem -OutFile coach\resources\riotgames.pem
Set-Location coach
npm install
npm test
