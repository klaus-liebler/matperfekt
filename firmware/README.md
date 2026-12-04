# Firmware

| Ordner | Inhalt |
|---|---|
| `common/` | Geräteseite des Monitor-&-Tune-Protokolls (C, transportunabhängig, auch für STM32 gedacht) |
| `esp32s3/` | ESP-IDF-Projekt für ESP32-S3 (getestet ist das Ziel ESP32-S3 SuperMini) |
| `test/` | Host-Test: kompiliert `common/` mit gcc und prüft es gegen den TypeScript-Decoder |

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

## VID/PID

`0x303A:0x8150` ist eine Test-PID unter der Espressif-VID. Für eine Veröffentlichung eine eigene PID
bei Espressif beantragen (kostenlos für ESP-Kunden) und in `esp32s3/main/usb_descriptors.h` sowie
`web/src/hw/webusb.ts` eintragen.
