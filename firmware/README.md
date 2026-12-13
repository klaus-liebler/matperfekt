# Firmware

| Ordner | Inhalt |
|---|---|
| `common/` | Geräteseite des Monitor-&-Tune-Protokolls (C, transportunabhängig, genutzt von ESP32-S3, Arduino Mega 2560 und STM32G431), dazu `mp_model.c`, das Modelle vom Browser rechnet, und `mp_vm.c` für eigene C#-Blöcke |
| `esp32s3/` | ESP-IDF-Projekt für ESP32-S3 (getestet mit einem ESP32-S3 DevKit, Nachbau des DevKitC-1, 8 MB Flash) |
| `mega2560/` | PlatformIO-Projekt für den Arduino Mega 2560: nur Ein- und Ausgänge für Modelle im Browser, Web Serial mit 500000 Baud und CRC (`docs/arduino-mega.md`) |
| `stm32g431/` | CMake-Projekt für STM32G431 auf dem RTOS rto5s (Submodul `stm32g431/rto5s`): HSOS_MiniG431 und WeAct G431 Core, WebUSB wie beim ESP32-S3 |
| `test/` | Host-Tests (Protokoll, Modelle, VM): kompilieren `common/` mit einem C-Compiler (`MT_CC`, cc/gcc/clang oder emcc, `web/test/host-cc.ts`) und prüfen es gegen die TypeScript-Seite |

## Arduino Mega 2560 bauen

Voraussetzung: PlatformIO mit der Plattform `atmelavr`.

```bash
cd firmware/mega2560
pio run
cd ../../web && npm run copy:firmware:mega
```

Flashen aus der App: **Hardware ▸ Firmware installieren**, Board „Arduino Mega 2560“ (über den Arduino-Bootloader, wie die Arduino-IDE).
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

## STM32G431 bauen und flashen

Zwei Boards, ein Chip (STM32G431CB, 128 KB Flash, 32 KB RAM): **HSOS_MiniG431** (Klaus' Board, ohne Quarz, ohne
BOOT0-Taster) und **WeAct G431 Core**. Die Firmware läuft auf dem RTOS rto5s (Submodul `stm32g431/rto5s`, fester Stand),
ohne CMSIS und ohne STM32Cube: Takt 170 MHz aus HSI16 über die PLL, USB aus HSI48 mit CRS (kein Quarz nötig, auch beim
WeAct nicht). Ein Bild je Board, beide aus denselben Quellen; die Pins stehen in `stm32g431/src/board.hpp`, die App hat
dieselben Tabellen in `web/src/engine/boards.ts` (ein Test vergleicht beide).

Voraussetzung: GCC 16 für arm-none-eabi (C++26) unter `C:/opt/msys64/ucrt64` wie bei rto5s, CMake ≥ 3.28 und Ninja.

```bash
git submodule update --init firmware/stm32g431/rto5s
cd firmware/stm32g431
export MP_WOLFSSL_SRC=…/wolfssl-src   # siehe unten
cmake --preset g431
cmake --build --preset g431
cd ../../web && npm run copy:firmware:g431
```

Ergebnis in `stm32g431/build`: `matperfekt_mini.elf/.bin` und `matperfekt_weact.elf/.bin`, die Fassung in
`build/gen/firmware.txt` (Version aus `CMakeLists.txt`, Kennung = SHA-256 über Quellen und rto5s-Stand).
`copy:firmware:g431` legt beide Bilder mit `manifest.json` nach `web/public/firmware/stm32g431/<Kennung>/`.

**wolfSSL:** rto5s bindet wolfSSL per FetchContent immer ein, auch wenn MatPerfekt es nicht nutzt (SSH ist aus). Damit
beim Konfigurieren nichts heruntergeladen wird, zeigt `MP_WOLFSSL_SRC` auf einen vorhandenen Quellbaum, z. B. den aus
einem rto5s-Build (`rto5s/build/arm-g431/_deps/wolfssl-src`). Ist die Variable leer, lädt CMake wolfSSL einmal herunter.

Grenzen gegenüber dem ESP32-S3 (RAM): Modellbild höchstens 6 KB (`MP_MAX_IMAGE`), Speicher der Blöcke 10 KB
(`MP_MAX_MEMORY`), Heap 14 KB, Aufzeichnung 6000 Messwerte, höchstens 32 Pins. Ein zu großes Modell lehnt das Gerät
beim Laden mit Fehlermeldung ab. Abtastung 1 kHz aus TIM7; gerechnet wird im Steuer-Thread, nicht im Interrupt
(Begründung in `src/main.cpp`).

### Erstes Flashen

- **HSOS_MiniG431:** kein BOOT0-Taster (PB8 ist BOOT0 und zugleich FDCAN1_RX). Entweder über SWD (Stecker STDC14,
  STM32CubeProgrammer: `STM32_Programmer_CLI -c port=SWD -w build/matperfekt_mini.bin 0x08000000 -v -rst`) oder PB8
  beim Einstecken mit 3,3 V verbinden: Dann startet der ROM-Bootloader (USB-DFU), und die App flasht wie unten.
- **WeAct G431 Core:** BOOT0 gedrückt halten, NRST drücken, BOOT0 loslassen.

Danach geht jedes Update aus der App (**Hardware ▸ Firmware installieren**, Board „HSOS MiniG431“ bzw. „WeAct G431 Core“):
Läuft MatPerfekt-Firmware, schickt die App den Befehl BOOTLOADER. Die Firmware merkt sich das in einem RAM-Wort, startet
neu und springt vor allem anderen in den System-Speicher (0x1FFF0000); die Option-Bytes bleiben unverändert. Die App
spricht dann mit dem ROM-Bootloader („STM32 BOOTLOADER“, USB-ID 0483:DF11) über WebUSB und DfuSe (`web/src/hw/dfuse.ts`):
Seiten löschen, ab 0x08000000 schreiben, zurücklesen, Firmware starten.

### Treiber und Rechte

- **Windows:** Die Firmware meldet WinUSB selbst an (Microsoft-OS-2.0-Deskriptor), dafür ist nichts zu tun. Der
  ROM-Bootloader dagegen hat keinen Treiber, den Chrome öffnen darf: Einmal WinUSB für 0483:DF11 installieren, mit dem
  Treiberhelfer von MatPerfekt (Link im Dialog „Firmware installieren“, Quelltext `tools/g431-treiber`) oder mit Zadig.
  Der STM32CubeProgrammer bringt WinUSB für 0483:DF11 meist schon mit (so am 8.12.2026 bei Klaus). Ohne das erscheint
  der Bootloader nicht in der Auswahl der App.
- **macOS:** nichts nötig, Chrome spricht Firmware und Bootloader direkt an.
- **Linux:** udev-Regel für Firmware und Bootloader:

```
# /etc/udev/rules.d/50-matperfekt.rules (zusätzlich zur Zeile für den ESP32-S3)
SUBSYSTEM=="usb", ATTR{idVendor}=="1209", ATTR{idProduct}=="0001", MODE="0660", TAG+="uaccess"
SUBSYSTEM=="usb", ATTR{idVendor}=="0483", ATTR{idProduct}=="df11", MODE="0660", TAG+="uaccess"
```

### Stand

Gebaut und gegen Nachbildungen getestet (DfuSe-Bootloader, Pintabellen, Protokoll auf dem Host). **Am WeAct G431 Core
geprüft am 8.12.2026** (Windows 11, Edge): erstes Flashen per WebDFU aus der App (der WinUSB-Treiber für 0483:DF11 war
durch den STM32CubeProgrammer schon da), Bootloader-Sprung per Befehl und erneutes Flashen, Selbst-Neustart nach dem
Flashen (sonst hängt die Firmware, siehe `board_early_init`), WinUSB für die Firmware automatisch, LED PC6, ADC an PA0,
PWM an PA8 (Beispiele `g431-blink`, `g431-analog`). Offen: HSOS_MiniG431, Servo, Modell auf dem Gerät, Inkrementalgeber,
Pulszähler und die RGB-LEDs des MiniG431 (SK6812 an PC6).

## ESP32-S3-Firmware aus MatPerfekt installieren

Ohne ESP-IDF: **Hardware ▸ Firmware installieren** (mit offenem Modell für das Board unter „Zielhardware“) flasht die mitgelieferte Firmware über Web Serial
(Chrome/Edge), wie Thonny. Läuft schon MatPerfekt-Firmware (ab 2026.12.6), schaltet die App das Board selbst in den
Bootloader (Befehl BOOTLOADER, docs/protocol.md); sonst einmal **BOOT halten, RESET drücken, BOOT loslassen** und in der
Auswahl die serielle Schnittstelle („USB JTAG/serial debug unit“) wählen. Nach dem Flashen startet ein Watchdog-Reset die
Firmware, die App verbindet wieder über WebUSB. Ist auf dem Gerät eine ältere Fassung, meldet das die App beim Verbinden.

Neue Firmware in die App übernehmen: `idf.py build`, dann im Ordner `web` `npm run copy:firmware`. Das kopiert Bootloader,
Partitionstabelle und App nach `web/public/firmware/esp32s3/<Kennung>/` (mit `manifest.json`, eingecheckt). Die Fassung
steht in `esp32s3/CMakeLists.txt` (`PROJECT_VER`). Test am Board (überschreibt die Firmware): `npm run test:hw:flash`.

## Hardware-Test am Board

`npm run test:hw` (im Ordner `web`) prüft einen angeschlossenen ESP32-S3 mit MatPerfekt-Firmware über WebUSB, ohne Verdrahtung
und ohne Klick: Geräteinfo, Pinliste, BOOT-Taster und ADC, Zeitlimit der Ausgänge, Aufzeichnung und Ringpuffer, ein Modell
mit Parameteränderung im Betrieb und Rechenzeit, Abschalten ohne Lebenszeichen, Ablehnen von IO bei geladenem Modell und
einen eigenen C#-Block als Bytecode. Ohne Board wird der Test übersprungen. Der Test öffnet Edge (`PW_CHANNEL=chrome` für
Chrome) mit einem frischen Profil, in dem die WebUSB-Freigabe für das Board schon steht; die Seriennummer kommt unter
Windows aus der Geräteliste, sonst `HW_SERIAL=…` setzen. `HW_HEADLESS=0` zeigt das Fenster. Einzelne Prüfungen:
`node test/hw-board.mjs model vm`. Von Hand: `test/hw/board.html` im Dev-Server öffnen, „Verbinden“, dann in der
Konsole `await hw.run('info')`.

## Modelle auf dem Gerät

Gilt für ESP32-S3 und STM32G431 (dessen Grenzen siehe oben); der Arduino Mega rechnet keine Modelle.
Die Firmware enthält alle eingebauten Blöcke und wird nur einmal geflasht. Im Modell lädt **Hardware ▸ Auf Gerät** das Modell hoch und startet es. Im Browser erscheinen live die Signale mit „To Workspace“, einstellbare Parameter wirken sofort.

- Schrittweite: 1 ms oder mehr, als Teiler von 1 s (1, 2, 4, 5, 8, 10, 20 … ms).
- Eigene C#-Blöcke laufen als Bytecode in `common/mp_vm.c` (Blocktyp 39), siehe [docs/codeerzeugung.md](../docs/codeerzeugung.md).
- Der Takt hängt nicht vom Browser ab. Meldet der sich 3 s lang nicht, hält das Modell an, die Ausgänge gehen aus.
- Gerechnet wird mit 32-Bit-Gleitkommazahlen. Ein Test vergleicht jeden Block mit dem Simulator im Browser.
- Neuer Block: C-Funktion in `common/mp_model.c`, Eintrag in `web/src/engine/device-model.ts`, neu flashen.

## Ein- und Ausgänge

ESP32-S3: `esp32s3/main/io.c` stellt die Pins bereit: GPIO 1 bis 18, 21, 38 bis 42, 47 und 48. Analog messen GPIO 1 bis 10 (ADC1, bis etwa 3,1 V). Die RGB-LED (WS2812) des DevKit sitzt an GPIO 48 (DevKitC-1 v1.0 und viele Nachbauten) oder 38 (v1.1), angesteuert über RMT. Beim Einschalten und nach RESET blitzt die Firmware sie kurz an: **rot = GPIO 48, grün = GPIO 38**. Im Block „On Board RGB LED“ prüft „LED testen“ den eingestellten Pin am verbundenen Gerät.

**Zwei USB-Buchsen:** WebUSB läuft nur über die native Buchse („USB“/„OTG“, GPIO 19/20). Die Buchse „COM“/„UART“ (USB-Seriell-Wandler) taugt zum Flashen ohne BOOT-Taste und zeigt das Startprotokoll (115200 Baud), aber die App findet das Board dort nicht.
Arduino Mega 2560: `mega2560/src/io.cpp`, Pins in [docs/arduino-mega.md](../docs/arduino-mega.md). STM32G431:
`stm32g431/src/io.cpp` mit den Pintabellen in `stm32g431/src/board.hpp` (digital, analog, PWM, Servo).
Für einen anderen Chip füllt eine eigene `mt_io_driver_t` dieselben Funktionen, siehe `common/mt_protocol.h`.

## Sensoren an I2C und 1-Wire (STM32G431)

Die Blöcke **I2C-Sensor** und **DS18B20** (Kategorie Hardware) lesen Messwerte ins Modell, in **Echtzeit** und **Auf
Gerät**. Die Firmware misst in einem eigenen Thread (`stm32g431/src/sensors.cpp`, Treiber in `common/mt_sensor.c`), das
Modell liest die letzte Messung. Protokoll und Chipliste: [docs/protocol.md](../docs/protocol.md), Abschnitt „Sensoren“.

| Anschluss | HSOS MiniG431 | WeAct G431 Core |
|---|---|---|
| I2C1 | SCL PA15, SDA PB7 | SCL PA15, SDA PB7, Pull-ups 4,7 kΩ nach 3,3 V extern (die meisten Breakouts haben sie) |
| I2C2 (Grove) | SCL PC4, SDA PA8, Pull-ups 2,2 kΩ auf der Platine | – |
| 1-Wire (DS18B20) | PB10, 4,7 kΩ auf der Platine | PB10, 4,7 kΩ nach 3,3 V extern |

Chips: AHT10, AHT20, BH1750, BME280/BMP280, BME680, CCS811 (WAKE an GND), HDC1080, LSM6DS3, MPU6050, MS4525DO,
VL53L0X, ADS1115, TCS34725, DS18B20 direkt am Pin (mit VDD, keine parasitäre Speisung) und hinter einer DS2482-100.
100 kHz, höchstens 6 Sensoren; ein Sensor, der nicht antwortet, meldet sich in der Statuszeile und wird alle 0,5 s
neu versucht. Host-Test gegen nachgebildete Chips: `web/test/sensors.test.ts`. Beispiele: `examples/modelle/g431-*`.
**Am WeAct G431 Core geprüft am 13.12.2026:** BME280 an I2C1 (Beispiel `g431-bme280-wetterstation`), danach die
Messkarte mit derselben Firmware (Testmuster 257,4 kHz je Kanal, keine Verluste). Die übrigen Chips nur gegen die Nachbildungen.

## VID/PID

`0x303A:0x8150` ist eine Test-PID unter der Espressif-VID. Für eine Veröffentlichung eine eigene PID
bei Espressif beantragen (kostenlos für ESP-Kunden) und in `esp32s3/main/usb_descriptors.h` sowie
`web/src/hw/webusb.ts` eintragen.

STM32G431: `0x1209:0x0001` ist die Test-PID von pid.codes (offene VID für freie Hardware). Die Espressif-VID darf
nicht auf einen STM32, die VID von ST nur mit einer PID von ST. Vor einer Veröffentlichung bei pid.codes eine eigene PID
beantragen (kostenlos für Open-Source-Projekte) und in `stm32g431/src/main.cpp` sowie `web/src/hw/webusb.ts` eintragen.

## Lizenz

EUPL-1.2 wie das ganze Projekt (`LICENSE`). Die Mega-Firmware linkt den Arduino-AVR-Kern (LGPL-2.1-or-later) statisch;
der vollständige Quelltext liegt hier und baut mit `pio run`, damit lässt sie sich mit einem geänderten Kern neu bauen.
ESP32-S3: ESP-IDF und TinyUSB (Apache-2.0, MIT). STM32G431: rto5s (MIT). Übersicht: [THIRD-PARTY.md](../THIRD-PARTY.md).
