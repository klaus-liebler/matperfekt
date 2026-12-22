# G431-Treiberhelfer (Windows)

`matperfekt-g431-treiber.exe` bindet einmalig den Windows-Treiber **WinUSB** an den USB-DFU-Bootloader im ROM des
STM32G431 (USB-ID 0483:DF11). Danach flasht MatPerfekt die Firmware im Browser (WebUSB, Chrome/Edge). macOS braucht
nichts, Linux eine udev-Regel ([firmware/README.md](../../firmware/README.md)). Die App verlinkt das Programm im Dialog
„Firmware installieren“ (`web/public/tools/matperfekt-g431-treiber.exe`).

Ablauf: Programm starten (fragt nach Administratorrechten), Board in den Bootloader schalten (WeAct: BOOT0 halten, NRST
drücken, BOOT0 loslassen). Das Programm wartet bis 60 s auf 0483:DF11. Hat das Gerät schon WinUSB (z. B. durch den
STM32CubeProgrammer), tut es nichts. Sonst erzeugt es eine inf, signiert sie mit einem selbst erzeugten Zertifikat (wie
Zadig) und installiert sie, nur für dieses Gerät. `--quiet`: ohne „Taste drücken“ am Ende.

## Zweites Ziel: Logikanalysator

`matperfekt-la-treiber.exe` ist dasselbe Programm für 0925:3881 (Saleae-Nachbau, [docs/logikanalysator.md](../../docs/logikanalysator.md)):
`.\build.ps1 -Ziel la`. Installiert und geprüft auf HonorKL am 22.12.2026. Beide Ziele nutzen denselben Ordner `build/`.

## Bauen

Visual Studio mit C++ und die Quellen von libwdi 1.5.1 (GitHub-Release v1.5.1, z. B. nach `C:\repos\libwdi-1.5.1`):

```powershell
.\build.ps1 -Libwdi C:\repos\libwdi-1.5.1\libwdi-1.5.1
```

Das Skript lädt nichts herunter. Es kopiert den Ordner `libwdi/` der Quellen nach `build/`, wendet `patch.ps1` an, baut Installer, Embedder,
libwdi und `main.c` mit MSVC und legt das Programm nach `web/public/tools/`.

## Änderungen an libwdi

- WinUSB ohne WDK: `wdi_is_driver_supported(WDI_WINUSB)` gilt auch ohne `WDK_DIR`. WinUSB und KMDF sind ab Windows 8 im
  System; **keine Coinstaller von Microsoft** werden eingebettet oder mitgeliefert.
- Eigene `winusb.inf.in` (Include=winusb.inf, Needs=WINUSB.NT / WINUSB.NT.Services, nur x64 und ARM64) und `winusb.cat.in`
  (Katalog nur mit der inf).
- `embedder.h` verlangt keine der Treiberquellen mehr; `config.h` statt `msvc/config.h` (nur x64).

Lizenz: LGPL-3.0-or-later wie libwdi ([THIRD-PARTY.md](../../THIRD-PARTY.md)).

## Stand

Gebaut am 8.12.2026 (MSVC 14.50). Auf Klaus' Rechner hatte 0483:DF11 schon WinUSB (STM32CubeProgrammer); die eigentliche
Installation auf einem Rechner ohne Treiber ist noch nicht geprüft. Das Programm ist nicht signiert: Windows SmartScreen
warnt beim ersten Start („Weitere Informationen“, „Trotzdem ausführen“).
