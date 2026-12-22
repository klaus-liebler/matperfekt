# Baut den MatPerfekt-G431-Treiberhelfer (matperfekt-g431-treiber.exe, Windows x64) aus libwdi 1.5.1 und main.c.
#
# Voraussetzungen: Visual Studio mit C++ (MSVC, Windows SDK) und die Quellen von libwdi 1.5.1
# (https://github.com/pbatard/libwdi, Release v1.5.1), ausgepackt z. B. nach C:\repos\libwdi-1.5.1.
# Das Skript lädt nichts herunter.
#
#   .\build.ps1 -Libwdi C:\repos\libwdi-1.5.1\libwdi-1.5.1
#
# Änderungen an libwdi (patch.ps1 beschreibt sie; LGPL-3, Quellen und Änderungen liegen hier offen):
#   - WinUSB ohne WDK: wdi_is_driver_supported(WDI_WINUSB) gilt ohne WDK_DIR (WinUSB ist ab Windows 8 im System)
#   - eigene winusb.inf.in / winusb.cat.in ohne Microsoft-Coinstaller (Include=winusb.inf, Needs=WINUSB.NT)
#   - embedder.h verlangt nicht mehr WDK_DIR, LIBUSB0_DIR, LIBUSBK_DIR oder USER_DIR
param(
  [string]$Libwdi = 'C:\repos\libwdi-1.5.1\libwdi-1.5.1',
  # g431: STM32-Bootloader, la: Logikanalysator (Saleae-Nachbau)
  [ValidateSet('g431', 'la')][string]$Ziel = 'g431',
  [string]$Out = (Join-Path $PSScriptRoot '..\..\web\public\tools')
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$build = Join-Path $here 'build'
$src = Join-Path $Libwdi 'libwdi'
if (-not (Test-Path (Join-Path $src 'libwdi.c'))) { throw "libwdi-Quellen nicht gefunden: $src" }
if (-not (Select-String -Path (Join-Path $Libwdi 'ChangeLog') -Pattern 'v1\.5\.1' -Quiet)) { throw 'Erwartet libwdi 1.5.1 (ChangeLog)' }

# Arbeitskopie von libwdi/ anlegen und ändern
if (Test-Path $build) { Remove-Item -Recurse -Force $build }
New-Item -ItemType Directory $build | Out-Null
$lib = Join-Path $build 'libwdi'
Copy-Item -Recurse $src $lib
& (Join-Path $here 'patch.ps1') -Dir $lib
Copy-Item (Join-Path $here 'winusb.inf.in'), (Join-Path $here 'winusb.cat.in') $lib -Force
Copy-Item (Join-Path $here 'config.h') $lib -Force
# stdint.h/inttypes.h aus libwdi/msvc (ssize_t), nicht dessen config.h
Copy-Item (Join-Path $Libwdi 'msvc\stdint.h'), (Join-Path $Libwdi 'msvc\inttypes.h') $lib -Force
Set-Content -Path (Join-Path $lib 'build64.h') -Value '/* leer: nur 64 Bit */' -Encoding ascii
New-Item -ItemType Directory (Join-Path $build 'x64\Release\helper') -Force | Out-Null

# MSVC-Umgebung
$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vs) { throw 'Visual Studio mit C++ nicht gefunden' }
$vcvars = Join-Path $vs 'VC\Auxiliary\Build\vcvars64.bat'

$name = "matperfekt-$Ziel-treiber.exe"
$define = if ($Ziel -eq 'la') { '/DLOGIC_ANALYZER' } else { '' }
$flags = '/nologo /O1 /MT /W3 /D_CRT_SECURE_NO_WARNINGS /D_WIN32 /D_WIN64 /DNDEBUG /I. /utf-8'
$libs = 'setupapi.lib newdev.lib ole32.lib shell32.lib advapi32.lib crypt32.lib wintrust.lib user32.lib comctl32.lib'
$cmd = @"
@echo off
set "PATH=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer;%PATH%"
call "$vcvars" >nul
where cl >nul 2>nul || (echo MSVC-Umgebung fehlt & exit /b 1)
cd /d "$lib"
rem 1. Installer (läuft mit Administratorrechten und installiert die inf)
cl $flags installer.c /Fe..\x64\Release\helper\installer_x64.exe /link /SUBSYSTEM:CONSOLE setupapi.lib newdev.lib advapi32.lib ole32.lib shell32.lib user32.lib || exit /b 1
rem 2. Embedder: bettet Installer und Vorlagen in embedded.h ein
cl $flags embedder.c /Feembedder.exe || exit /b 1
.\embedder.exe embedded.h || exit /b 1
rem 3. libwdi und der Treiberhelfer
cl $flags /DLIBWDI_STATIC /c libwdi.c libwdi_dlg.c logging.c pki.c tokenizer.c vid_data.c || exit /b 1
cl $flags /DLIBWDI_STATIC $define "$here\main.c" libwdi.obj libwdi_dlg.obj logging.obj pki.obj tokenizer.obj vid_data.obj /Fe..\$name /link /MANIFEST:EMBED /MANIFESTUAC:"level='requireAdministrator' uiAccess='false'" $libs || exit /b 1
"@
$bat = Join-Path $build 'build.cmd'
Set-Content -Path $bat -Value $cmd -Encoding oem
cmd /c "`"$bat`""
if ($LASTEXITCODE -ne 0) { throw "Bauen fehlgeschlagen ($LASTEXITCODE)" }

$exe = Join-Path $build $name
New-Item -ItemType Directory $Out -Force | Out-Null
Copy-Item $exe $Out -Force
$hash = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower()
"Gebaut: $exe ($((Get-Item $exe).Length) Byte, SHA-256 $hash) → $Out"



