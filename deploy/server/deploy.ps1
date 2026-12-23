<#
.SYNOPSIS
  Baut MatPerfekt aus dem lokalen Arbeitsverzeichnis und stellt es auf einem Linux-Server mit nginx unter /matperfekt/ bereit.
  Kein GitHub nötig. Ziel wie bei allen Systemen: SERVER="admin@host" (bzw. Name aus .ssh\config) in
  deploy\server\konfiguration.lokal.env (nicht im Repository, Vorlage konfiguration.lokal.env.beispiel); -Server überschreibt es.
.DESCRIPTION
  MatPerfekt ist rein statisch (Vite-Build mit .NET-WebAssembly-Laufzeit, alle Pfade relativ). Das Skript
    1. baut den lokalen Stand: .NET-WASM-Laufzeit (dotnet publish, braucht .NET 10 SDK mit Workload wasm-tools) und
       Web-App (Vite, braucht Node 22 und klaus-liebler/npm-packages als Nachbarordner) nach web/dist,
    2. packt web/dist samt .br- und .gz-Dateien (nginx liefert brotli, wenn das Modul da ist, sonst gzip) nach matperfekt.tar.gz,
    3. lädt Paket und server.sh per scp hoch und ruft server.sh mit sudo auf (fragt nach dem sudo-Passwort):
       Dateien nach /var/www/matperfekt (vorige Fassung: /var/www/matperfekt.vorher),
       nginx-Einbindung <NGINX_APPS_D>/matperfekt.conf ohne Zugangspasswort (Standard /etc/nginx/apps.d).
.EXAMPLE
  .\deploy\server\deploy.ps1                 # lokal bauen und ausrollen
  .\deploy\server\deploy.ps1 -OhneDotnet     # .NET-Laufzeit aus web\public\dotnet unverändert lassen, nur die Web-App bauen
  .\deploy\server\deploy.ps1 -OhneBauen      # web\dist genau so ausrollen, wie es gerade liegt
  .\deploy\server\deploy.ps1 -NurPaket       # nur matperfekt.tar.gz bauen
  .\deploy\server\deploy.ps1 -Zurueck        # vorige Fassung auf dem Server wieder aktivieren
  .\deploy\server\deploy.ps1 -Server admin@test.example.org   # einmalig ein anderes Ziel
#>
param(
    # SSH-Ziel benutzer@host bzw. Name aus .ssh\config (Standard: SERVER aus konfiguration.lokal.env)
    [string]$Server = "",
    [switch]$OhneDotnet,
    [switch]$OhneBauen,
    [switch]$NurPaket,
    [switch]$Zurueck
)
$ErrorActionPreference = "Stop"
$wurzel = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$paket = Join-Path $PSScriptRoot "matperfekt.tar.gz"
$serverSkript = Join-Path $PSScriptRoot "server.sh"

# Vorgaben des eigenen Servers (konfiguration.lokal.env, nicht im Repository) – gleiche Datei und Schlüssel wie im coreperfect-Kit
$lokal = @{}
$lokalPfad = Join-Path $PSScriptRoot "konfiguration.lokal.env"
if (Test-Path $lokalPfad) {
    [IO.File]::ReadAllLines($lokalPfad, [Text.Encoding]::UTF8) |
        ForEach-Object { if ($_ -match '^\s*([A-Z_]+)="([^"]*)"') { $lokal[$Matches[1]] = $Matches[2] } }
}
if (-not $Server) { $Server = $lokal["SERVER"] }
# Ein Satzzeichen am Befehl („-OhneBauen.“) bindet PowerShell als Ziel: „.“ statt des Servers, scp meldet dann nur
# „Das System kann das angegebene Laufwerk nicht finden“. Darum das Ziel prüfen, bevor etwas gebaut oder hochgeladen wird.
if ($Server -and $Server -notmatch '^([A-Za-z0-9._-]+@)?[A-Za-z0-9][A-Za-z0-9.-]*$') {
    throw "Ziel '$Server' ist kein SSH-Ziel (benutzer@host oder Name aus .ssh\config). Steht ein Punkt oder anderes Zeichen am Ende des Befehls?"
}
if (-not $Server -and -not $NurPaket) { throw "Ziel fehlt: SERVER=`"admin@host`" in deploy\server\konfiguration.lokal.env eintragen (nicht im Repository) oder -Server admin@host angeben." }
$optionen = @()
if ($lokal["NGINX_APPS_D"]) {
    if ($lokal["NGINX_APPS_D"] -notmatch '^/[A-Za-z0-9._/-]+$') { throw "NGINX_APPS_D: absoluter Pfad erwartet, nicht '$($lokal["NGINX_APPS_D"])'." }
    $optionen += "--apps-d", $lokal["NGINX_APPS_D"]
}
if ($lokal["TEX_PROXY"]) {
    if ($lokal["TEX_PROXY"] -notmatch '^[0-9]{2,5}$') { throw "TEX_PROXY: Portnummer erwartet, nicht '$($lokal["TEX_PROXY"])'." }
    $optionen += "--tex-proxy", $lokal["TEX_PROXY"]
}
if ($lokal["HOST"]) {
    if ($lokal["HOST"] -notmatch '^[A-Za-z0-9.-]+$') { throw "HOST: Hostname erwartet, nicht '$($lokal["HOST"])'." }
    $optionen += "--host", $lokal["HOST"]
}

function Auf-Server([string]$argumente) {
    $argumente = (@($argumente) + $optionen | Where-Object { $_ }) -join ' '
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
        npm run fetch:tex;        if ($LASTEXITCODE) { throw "TeX-Laufzeit für den LaTeX-Editor fehlt (npm run fetch:tex, lädt ≈ 250 MB beim ersten Mal)" }
        npm run build;            if ($LASTEXITCODE) { throw "Vite-Build fehlgeschlagen" }
    } finally { Pop-Location }
}
if (-not (Test-Path (Join-Path $dist "index.html"))) { throw "web\dist fehlt – erst bauen (ohne -OhneBauen)" }

$bau = Join-Path ([IO.Path]::GetTempPath()) "matperfekt-bau"
if (Test-Path $bau) { Remove-Item -Recurse -Force $bau }
Copy-Item -Recurse $dist $bau

if (-not (Get-ChildItem (Join-Path $bau "dotnet") -Filter dotnet.js -Recurse -ErrorAction SilentlyContinue)) { throw "Build ohne .NET-Laufzeit (dotnet\<Kennung>\_framework\dotnet.js fehlt) – ohne -OhneDotnet bauen" }
# LaTeX-Editor: die TeX-Laufzeit (statische WASM-/Formatdateien, npm run fetch:tex) muss im Paket liegen; auf dem Server läuft kein TeX
if (-not (Get-ChildItem (Join-Path $bau "tex") -Filter *.wasm -Recurse -ErrorAction SilentlyContinue)) { throw "Build ohne TeX-Laufzeit (dist\tex\<Kennung>\ fehlt) – npm run fetch:tex, dann neu bauen" }
tar -czf $paket -C $bau .
if ($LASTEXITCODE) { throw "tar fehlgeschlagen" }
Remove-Item -Recurse -Force $bau
Write-Host "Paket: $paket ($([math]::Round((Get-Item $paket).Length / 1MB, 1)) MB)"
if ($NurPaket) { return }

scp $paket "${Server}:/tmp/matperfekt.tar.gz"
if ($LASTEXITCODE) { throw "Hochladen fehlgeschlagen" }
Auf-Server ""
Remove-Item $paket
