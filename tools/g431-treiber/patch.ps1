# Änderungen an der Arbeitskopie von libwdi 1.5.1 (LGPL-3) für den G431-Treiberhelfer. Aufruf aus build.ps1.
param([Parameter(Mandatory)][string]$Dir)
$ErrorActionPreference = 'Stop'

function Edit-Text([string]$file, [string]$old, [string]$new) {
  $p = Join-Path $Dir $file
  $t = [IO.File]::ReadAllText($p)
  $o = $old -replace "`r`n", "`n"
  $t2 = $t -replace "`r`n", "`n"
  if (-not $t2.Contains($o)) { throw "patch.ps1: Stelle in $file nicht gefunden (andere libwdi-Fassung?)" }
  [IO.File]::WriteAllText($p, $t2.Replace($o, $new))
}

# 1. WinUSB ohne WDK: ab Windows 8 bringt das System WinUSB und KMDF mit, Coinstaller sind nicht nötig
Edit-Text 'libwdi.c' @"
	case WDI_WINUSB:
#if defined(WDK_DIR)
		return TRUE;
#else
		return FALSE;
#endif
"@ @"
	case WDI_WINUSB:
		return TRUE;	// MatPerfekt: WinUSB aus Windows, ohne WDK und Coinstaller
"@

# 2. embedder.h: ohne WDK_DIR/LIBUSB0_DIR/LIBUSBK_DIR/USER_DIR bauen (eingebettet werden nur Installer und Vorlagen)
Edit-Text 'embedder.h' @"
#error at least one of WDK_DIR, LIBUSB0_DIR, LIBUSBK_DIR or USER_DIR must be defined - check your config.h
"@ @"
/* MatPerfekt: nur WinUSB aus Windows, keine eingebetteten Treiberdateien */
"@
