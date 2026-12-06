<#
.SYNOPSIS
  Baut MatPerfekt aus dem lokalen Arbeitsverzeichnis und stellt es unter https://liebler.iui.hs-osnabrueck.de/matperfekt/ bereit
  (Muster: fraktionperfekt/deploy/grevensgral). Kein GitHub nötig.
.DESCRIPTION
  MatPerfekt ist rein statisch (Vite-Build mit .NET-WebAssembly-Laufzeit, alle Pfade relativ). Das Skript
    1. baut den lokalen Stand: .NET-WASM-Laufzeit (dotnet publish, braucht .NET 10 SDK mit Workload wasm-tools) und
       Web-App (Vite, braucht Node 22 und klaus-liebler/npm-packages als Nachbarordner) nach web/dist,
    2. packt web/dist samt .br- und .gz-Dateien (nginx liefert brotli, wenn das Modul da ist, sonst gzip) nach matperfekt.tar.gz,
    3. lädt Paket und server.sh per scp hoch und ruft server.sh mit sudo auf (fragt nach dem sudo-Passwort):
       Dateien nach /var/www/matperfekt (vorige Fassung: /var/www/matperfekt.vorher),
       nginx-Einbindung /etc/nginx/liebler.d/matperfekt.conf ohne Zugangspasswort.
.EXAMPLE
  .\deploy\liebler\deploy.ps1                 # lokal bauen und ausrollen
  .\deploy\liebler\deploy.ps1 -OhneDotnet     # .NET-Laufzeit aus web\public\dotnet unverändert lassen, nur die Web-App bauen
  .\deploy\liebler\deploy.ps1 -OhneBauen      # web\dist genau so ausrollen, wie es gerade liegt
  .\deploy\liebler\deploy.ps1 -NurPaket       # nur matperfekt.tar.gz bauen
  .\deploy\liebler\deploy.ps1 -Zurueck        # vorige Fassung auf dem Server wieder aktivieren
#>
param(
    [string]$Server = "liebler",
    [switch]$OhneDotnet,
    [switch]$OhneBauen,
    [switch]$NurPaket,
    [switch]$Zurueck
)
$ErrorActionPreference = "Stop"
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

$web = Join-Path $wurzel "web"
$dist = Join-Path $web "dist"
if (-not $OhneBauen) {
    if (-not (Test-Path (Join-Path $wurzel "..\npm-packages\@klaus-liebler\ui-shell"))) {
        throw "ui-shell fehlt: klaus-liebler/npm-packages als Nachbarordner von matperfekt auschecken"
    }
    Push-Location $web
    try {
        if (-not (Test-Path "node_modules")) { npm install; if ($LASTEXITCODE) { throw "npm install fehlgeschlagen" } }
        if (-not $OhneDotnet) {
            npm run build:dotnet; if ($LASTEXITCODE) { throw ".NET-Build fehlgeschlagen (Workload wasm-tools installiert? dotnet workload install wasm-tools)" }
        }
        npm run build;            if ($LASTEXITCODE) { throw "Vite-Build fehlgeschlagen" }
    } finally { Pop-Location }
}
if (-not (Test-Path (Join-Path $dist "index.html"))) { throw "web\dist fehlt – erst bauen (ohne -OhneBauen)" }

$bau = Join-Path ([IO.Path]::GetTempPath()) "matperfekt-bau"
if (Test-Path $bau) { Remove-Item -Recurse -Force $bau }
Copy-Item -Recurse $dist $bau

if (-not (Get-ChildItem (Join-Path $bau "dotnet") -Filter dotnet.js -Recurse -ErrorAction SilentlyContinue)) { throw "Build ohne .NET-Laufzeit (dotnet\<Kennung>\_framework\dotnet.js fehlt) – ohne -OhneDotnet bauen" }
tar -czf $paket -C $bau .
if ($LASTEXITCODE) { throw "tar fehlgeschlagen" }
Remove-Item -Recurse -Force $bau
Write-Host "Paket: $paket ($([math]::Round((Get-Item $paket).Length / 1MB, 1)) MB)"
if ($NurPaket) { return }

scp $paket "${Server}:/tmp/matperfekt.tar.gz"
if ($LASTEXITCODE) { throw "Hochladen fehlgeschlagen" }
Auf-Server ""
Remove-Item $paket
