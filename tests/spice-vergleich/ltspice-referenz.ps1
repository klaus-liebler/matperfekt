# Referenzen aus LTspice für den Schaltungsvergleich (dotnet/MatPerfekt.Tests/SpiceVergleichTests.cs): rechnet jede
# Netzliste unter schaltungen/ im Batchmodus und legt nach referenz/ltspice die Kurven (ASCII-Rawdatei) und die
# .meas-Werte (name=wert) ab. Aufruf in PowerShell im Ordner tests/spice-vergleich:  .\ltspice-referenz.ps1
# LTspice suchen: -LTspice "C:\Pfad\LTspice.exe" oder die üblichen Installationsorte.
param([string]$LTspice)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not $LTspice) {
  $LTspice = @(
    "$env:LOCALAPPDATA\Programs\ADI\LTspice\LTspice.exe",
    "$env:ProgramFiles\ADI\LTspice\LTspice.exe",
    "$env:ProgramFiles\LTC\LTspiceXVII\XVIIx64.exe"
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $LTspice -or -not (Test-Path $LTspice)) { throw 'LTspice nicht gefunden. Pfad mit -LTspice angeben.' }
$out = Join-Path $PSScriptRoot 'referenz\ltspice'
New-Item -ItemType Directory -Force $out | Out-Null
(Get-Item $LTspice).VersionInfo.ProductVersion | Set-Content -Encoding ascii (Join-Path $out 'VERSION')
$work = Join-Path ([IO.Path]::GetTempPath()) 'matperfekt-ltspice'
New-Item -ItemType Directory -Force $work | Out-Null

# LTspice schreibt die .log-Datei je nach Fassung als UTF-16 oder als ANSI
function Read-Log([string]$path) {
  $bytes = [IO.File]::ReadAllBytes($path)
  if ($bytes.Length -gt 1 -and $bytes[1] -eq 0) { return [Text.Encoding]::Unicode.GetString($bytes) }
  return [Text.Encoding]::Default.GetString($bytes)
}

foreach ($cir in Get-ChildItem (Join-Path $PSScriptRoot 'schaltungen') -Filter *.cir) {
  $name = $cir.BaseName
  $copy = Join-Path $work $cir.Name
  # Ohne Kompression der Kurven (LTspice dünnt sie sonst aus, Spitzen an Schaltflanken gingen verloren)
  $netlist = (Get-Content $cir.FullName -Raw) -replace '(?mi)^\.end\s*$', ".options plotwinsize=0`r`n.end"
  [IO.File]::WriteAllText($copy, $netlist, [Text.Encoding]::Default)
  Remove-Item (Join-Path $work "$name.raw"), (Join-Path $work "$name.log") -ErrorAction SilentlyContinue
  Start-Process -FilePath $LTspice -ArgumentList '-b', '-ascii', "`"$copy`"" -Wait -NoNewWindow
  $raw = Join-Path $work "$name.raw"
  if (-not (Test-Path $raw)) { Write-Host "${name}: keine Rawdatei (siehe $work\$name.log)"; continue }
  # Kopf ohne lokalen Pfad (Benutzername) und ohne Datum, damit die Referenz nur bei neuen Werten anders aussieht
  $text = [IO.File]::ReadAllText($raw, [Text.Encoding]::Default)
  $text = $text -replace '(?m)^Title: .*$', "Title: $name" -replace '(?m)^Date: .*\r?\n', ''
  [IO.File]::WriteAllText((Join-Path $out "$name.raw"), $text, [Text.Encoding]::ASCII)
  # .meas: „vend: v(out)=0.99326 at 0.005“ (FIND: Wert nach =), „t50: V(out)=0.5 AT 0.000693“ (WHEN: Zeit nach dem
  # großen AT), „vmax: MAX(v(out))=1.6046 FROM 0 TO 0.002“, „t50=0.000693“
  $meas = @()
  if (Test-Path (Join-Path $work "$name.log")) {
    foreach ($line in (Read-Log (Join-Path $work "$name.log")) -split "`r?`n") {
      if ($line -match '^Options:') { continue } # z. B. „Options:plotwinsize=0“, kein Messwert
      if ($line -cmatch '^([A-Za-z_][\w]*):.*\sAT\s+([-+0-9.eE]+)\s*$') { $meas += "$($Matches[1].ToLower())=$($Matches[2])" }
      elseif ($line -match '^([A-Za-z_][\w]*)(:\s*[^=]*)?=\s*([-+0-9.eE]+)') { $meas += "$($Matches[1].ToLower())=$($Matches[3])" }
    }
  }
  $measFile = Join-Path $out "$name.meas"
  if ($meas.Count) { $meas | Set-Content -Encoding ascii $measFile } elseif (Test-Path $measFile) { Remove-Item $measFile }
  Write-Host "${name}: ok"
}
