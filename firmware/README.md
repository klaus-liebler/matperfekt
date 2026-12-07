# Firmware

| Ordner | Inhalt |
|---|---|
| `common/` | Geräteseite des Monitor-&-Tune-Protokolls (C, transportunabhängig, auch für STM32 gedacht), dazu `mp_model.c`, das Modelle vom Browser rechnet |
| `esp32s3/` | ESP-IDF-Projekt für ESP32-S3 (getestet mit einem ESP32-S3 DevKit, Nachbau des DevKitC-1, 8 MB Flash) |
| `mega2560/` | PlatformIO-Projekt für den Arduino Mega 2560: nur Ein- und Ausgänge für Modelle im Browser, Web Serial mit 500000 Baud und CRC (`docs/arduino-mega.md`) |
| `test/` | Host-Test: kompiliert `common/` mit gcc und prüft es gegen den TypeScript-Decoder |

## Arduino Mega 2560 bauen

Voraussetzung: PlatformIO mit der Plattform `atmelavr`.

```bash
cd firmware/mega2560
pio run
cd ../../web && npm run copy:firmware:mega
```

Flashen aus der App: **Gerät ▸ Firmware installieren**, Board „Arduino Mega 2560“ (über den Arduino-Bootloader, wie die Arduino-IDE).
Ohne App: `pio run -t upload`.

## ESP32-S3 bauen und flashen

Voraussetzung: ESP-IDF ≥ 5.3.

```bash
cd firmware/esp32s3
idf.py set-target esp32s3
idf.py build
idf.py -p /dev/ttyACM0 flash
```

Die Firmware übernimmt den USB-C-Anschluss für TinyUSB. Damit verschwindet die USB-Serial/JTAG-Schnittstelle.
Zum erneuten Flashen **BOOT gedrückt halten, RESET drücken, BOOT loslassen** – dann ist der Bootloader wieder erreichbar.
Log-Ausgaben gehen auf UART0 (TX = GPIO43).

### Linux: Zugriff ohne root

```
# /etc/udev/rules.d/50-matperfekt.rules
SUBSYSTEM=="usb", ATTR{idVendor}=="303a", ATTR{idProduct}=="8150", MODE="0660", TAG+="uaccess"
```

Danach `sudo udevadm control --reload && sudo udevadm trigger`.

### Windows

Kein Treiber nötig: Die Firmware meldet per Microsoft-OS-2.0-Deskriptor WinUSB an.

## Firmware aus MatPerfekt installieren

Ohne ESP-IDF: **Gerät ▸ Firmware installieren** (oder Modell ▸ Hardware) flasht die mitgelieferte Firmware über Web Serial
(Chrome/Edge), wie Thonny. Läuft schon MatPerfekt-Firmware (ab 2026.12.6), schaltet die App das Board selbst in den
Bootloader (Befehl BOOTLOADER, docs/protocol.md); sonst einmal **BOOT halten, RESET drücken, BOOT loslassen** und in der
Auswahl die serielle Schnittstelle („USB JTAG/serial debug unit“) wählen. Nach dem Flashen startet ein Watchdog-Reset die
Firmware, die App verbindet wieder über WebUSB. Ist auf dem Gerät eine ältere Fassung, meldet das die App beim Verbinden.

Neue Firmware in die App übernehmen: `idf.py build`, dann im Ordner `web` `npm run copy:firmware`. Das kopiert Bootloader,
Partitionstabelle und App nach `web/public/firmware/esp32s3/<Kennung>/` (mit `manifest.json`, eingecheckt). Die Fassung
steht in `esp32s3/CMakeLists.txt` (`PROJECT_VER`). Test am Board (überschreibt die Firmware): `npm run test:hw:flash`.

## Hardware-Test am Board

`npm run test:hw` (im Ordner `web`) prüft ein angeschlossenes Board mit MatPerfekt-Firmware über WebUSB, ohne Verdrahtung
und ohne Klick: Geräteinfo, Pinliste, BOOT-Taster und ADC, Zeitlimit der Ausgänge, Aufzeichnung und Ringpuffer, ein Modell
mit Parameteränderung im Betrieb und Rechenzeit, Abschalten ohne Lebenszeichen, Ablehnen von IO bei geladenem Modell und
einen eigenen C#-Block als Bytecode. Ohne Board wird der Test übersprungen. Der Test öffnet Edge (`PW_CHANNEL=chrome` für
Chrome) mit einem frischen Profil, in dem die WebUSB-Freigabe für das Board schon steht; die Seriennummer kommt unter
Windows aus der Geräteliste, sonst `HW_SERIAL=…` setzen. `HW_HEADLESS=0` zeigt das Fenster. Einzelne Prüfungen:
`node test/hw-board.mjs model vm`. Von Hand: `test/hw/board.html` im Dev-Server öffnen, „Verbinden“, dann in der
Konsole `await hw.run('info')`.

## Modelle auf dem Gerät

Die Firmware enthält alle eingebauten Blöcke und wird nur einmal geflasht. Im Modell lädt **Simulation ▸ Auf Gerät** das Modell hoch und startet es. Im Browser erscheinen live die Signale mit „To Workspace“, einstellbare Parameter wirken sofort.

- Schrittweite: 1 ms oder mehr, als Teiler von 1 s (1, 2, 4, 5, 8, 10, 20 … ms).
- Eigene C#-Blöcke laufen als Bytecode in `common/mp_vm.c` (Blocktyp 39), siehe [docs/codeerzeugung.md](../docs/codeerzeugung.md).
- Der Takt hängt nicht vom Browser ab. Meldet der sich 3 s lang nicht, hält das Modell an, die Ausgänge gehen aus.
- Gerechnet wird mit 32-Bit-Gleitkommazahlen. Ein Test vergleicht jeden Block mit dem Simulator im Browser.
- Neuer Block: C-Funktion in `common/mp_model.c`, Eintrag in `web/src/engine/device-model.ts`, neu flashen.

## Ein- und Ausgänge

`esp32s3/main/io.c` stellt die Pins bereit: GPIO 1 bis 18, 21, 38 bis 42, 47 und 48. Analog messen GPIO 1 bis 10 (ADC1, bis etwa 3,1 V). Die RGB-LED (WS2812) des DevKit sitzt an GPIO 48 (DevKitC-1 v1.0 und viele Nachbauten) oder 38 (v1.1), angesteuert über RMT. Beim Einschalten und nach RESET blitzt die Firmware sie kurz an: **rot = GPIO 48, grün = GPIO 38**. Im Block „On Board RGB LED“ prüft „LED testen“ den eingestellten Pin am verbundenen Gerät.

**Zwei USB-Buchsen:** WebUSB läuft nur über die native Buchse („USB“/„OTG“, GPIO 19/20). Die Buchse „COM“/„UART“ (USB-Seriell-Wandler) taugt zum Flashen ohne BOOT-Taste und zeigt das Startprotokoll (115200 Baud), aber die App findet das Board dort nicht.
Für einen anderen Chip füllt eine eigene `mt_io_driver_t` dieselben Funktionen, siehe `common/mt_protocol.h`.

## VID/PID

`0x303A:0x8150` ist eine Test-PID unter der Espressif-VID. Für eine Veröffentlichung eine eigene PID
bei Espressif beantragen (kostenlos für ESP-Kunden) und in `esp32s3/main/usb_descriptors.h` sowie
`web/src/hw/webusb.ts` eintragen.

## Lizenz

EUPL-1.2 wie das ganze Projekt (`LICENSE`). Die Mega-Firmware linkt den Arduino-AVR-Kern (LGPL-2.1-or-later) statisch;
der vollständige Quelltext liegt hier und baut mit `pio run`, damit lässt sie sich mit einem geänderten Kern neu bauen.
ESP32-S3: ESP-IDF und TinyUSB (Apache-2.0, MIT). Übersicht: `THIRD-PARTY.md`.
