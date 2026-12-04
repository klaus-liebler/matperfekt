<#
.SYNOPSIS
  Stellt MatPerfekt öffentlich unter https://liebler.iui.hs-osnabrueck.de/matperfekt/ bereit (Muster: fraktionperfekt/deploy/grevensgral).
.DESCRIPTION
  MatPerfekt ist rein statisch (Vite-Build mit .NET-WebAssembly-Laufzeit, alle Pfade relativ). Das Skript
    1. holt den fertigen Build (web/dist) – standardmäßig das CI-Artefakt „matperfekt-web“ des letzten grünen Laufs auf main
       (braucht die GitHub-CLI gh, angemeldet), mit -Lokal stattdessen selbst gebaut (braucht Node 22, .NET 10 SDK mit
       Workload wasm-tools und klaus-liebler/npm-packages als Nachbarordner),
    2. packt ihn ohne die .br-Dateien (nginx liefert die .gz-Dateien per gzip_static) nach matperfekt.tar.gz,
    3. lädt Paket und server.sh hoch und ruft server.sh mit sudo auf (fragt nach dem sudo-Passwort):
       Dateien nach /var/www/matperfekt (vorige Fassung: /var/www/matperfekt.vorher),
       nginx-Einbindung /etc/nginx/liebler.d/matperfekt.conf ohne Zugangspasswort.
.EXAMPLE
  .\deploy\liebler\deploy.ps1                    # CI-Artefakt von main ausrollen
  .\deploy\liebler\deploy.ps1 -Lokal             # selbst bauen und ausrollen
  .\deploy\liebler\deploy.ps1 -Lauf 123456789    # Artefakt eines bestimmten CI-Laufs (z. B. eines PR-Zweigs)
  .\deploy\liebler\deploy.ps1 -NurPaket          # nur matperfekt.tar.gz bauen
  .\deploy\liebler\deploy.ps1 -Zurueck           # vorige Fassung auf dem Server wieder aktivieren
#>
param(
    [string]$Server = "liebler",
    [switch]$Lokal,
    [string]$Lauf,
    [switch]$NurPaket,
    [switch]$Zurueck
)
$ErrorActionPreference = "Stop"
$repo = "klaus-liebler/matperfekt"
$wurzel = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$paket = Join-Path $PSScriptRoot "matperfekt.tar.gz"
$serverSkript = Join-Path $PSScriptRoot "server.sh"

function Auf-Server([string]$argumente) {
    scp $serverSkript "${Server}:/tmp/matperfekt-server.sh"
    if ($LASTEXITCODE) { throw "Hochladen fehlgeschlagen" }
    ssh -t $Server "sed -i 's/\r$//' /tmp/matperfekt-server.sh && sudo bash /tmp/matperfekt-server.sh $argumente; rc=`$?; rm -f /tmp/matperfekt-server.sh; exit `$rc"
    if ($LASTEXITCODE) { throw "Auf dem Server fehlgeschlagen" }
}

if ($Zurueck) { Auf-Server "--zurueck"; return }

$bau = Join-Path ([IO.Path]::GetTempPath()) "matperfekt-bau"
if (Test-Path $bau) { Remove-Item -Recurse -Force $bau }

if ($Lokal) {
    Push-Location (Join-Path $wurzel "web")
    try {
        npm ci;                if ($LASTEXITCODE) { throw "npm ci fehlgeschlagen" }
        npm run build:dotnet;  if ($LASTEXITCODE) { throw ".NET-Build fehlgeschlagen (Workload wasm-tools installiert?)" }
        npm run build;         if ($LASTEXITCODE) { throw "Vite-Build fehlgeschlagen" }
    } finally { Pop-Location }
    Copy-Item -Recurse (Join-Path $wurzel "web\dist") $bau
} else {
    if (-not $Lauf) {
        gh auth status *> $null
        if ($LASTEXITCODE) { throw "GitHub-CLI nicht angemeldet: einmal 'gh auth login' ausführen (oder mit -Lokal selbst bauen)" }
        $Lauf = gh run list -R $repo --workflow CI --branch main --status success --limit 1 --json databaseId --jq ".[0].databaseId"
        if ($LASTEXITCODE -or -not $Lauf) { throw "Kein grüner CI-Lauf auf main gefunden" }
    }
    Write-Host "CI-Lauf ${Lauf}: https://github.com/$repo/actions/runs/$Lauf"
    gh run download $Lauf -R $repo -n matperfekt-web -D $bau
    if ($LASTEXITCODE) { throw "Artefakt matperfekt-web nicht ladbar (nach 14 Tagen gelöscht? Dann -Lokal oder CI neu laufen lassen)" }
}

if (-not (Test-Path (Join-Path $bau "dotnet\_framework\dotnet.js"))) { throw "Build ohne .NET-Laufzeit (dotnet\_framework\dotnet.js fehlt)" }
Get-ChildItem $bau -Recurse -Filter *.br | Remove-Item
tar -czf $paket -C $bau .
if ($LASTEXITCODE) { throw "tar fehlgeschlagen" }
Remove-Item -Recurse -Force $bau
Write-Host "Paket: $paket ($([math]::Round((Get-Item $paket).Length / 1MB, 1)) MB)"
if ($NurPaket) { return }

scp $paket "${Server}:/tmp/matperfekt.tar.gz"
if ($LASTEXITCODE) { throw "Hochladen fehlgeschlagen" }
Auf-Server ""
Remove-Item $paket
