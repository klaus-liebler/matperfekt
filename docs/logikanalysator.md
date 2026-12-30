# Logikanalysator

Digitale Signale auf acht Kanälen mit bis zu 24 MHz aufnehmen und als Protokoll lesen, im Browser über WebUSB. Gedacht für
die verbreiteten Saleae-Nachbauten mit Cypress FX2LP (USB-Kennung `0925:3881`). Vorbild für den Umfang ist
sigrok/PulseView; dessen `.sr`-Dateien lassen sich öffnen und speichern.

> **Am echten Gerät geprüft** (HonorKL, 22.12.2026, ohne Browser): Firmware, Takt (24 MHz: 23,997 MHz gemessen, 8 s ohne Lücke), 20 kHz bis 24 MHz.
> **Noch offen:** Betrieb aus dem Browser und echte Signale an den Eingängen, siehe [Prüfliste](#am-echten-gerät-prüfen).

- Code: `web/src/logic/` (`fx2.ts` Gerät und Firmware, `capture.ts` Aufnahme und Trigger, `decoders.ts`, `formats.ts`, `signals.ts` Demo, `analyzer.ts` Steuerung), `web/src/workspaces/logic-view.ts` (Ansicht)
- Tests: `web/test/logic-analyzer.test.ts`, `web/test/e2e-logic.mjs`

## Anschließen

1. Chrome oder Edge nehmen (WebUSB). PulseView und Saleae Logic müssen geschlossen sein.
2. Windows: einmalig den [Treiberhelfer](../tools/g431-treiber/README.md) starten (Link „Windows-Treiber“ in der App). Er bindet WinUSB an `0925:3881`. Linux braucht eine udev-Regel.
3. **Masse** des Analysators mit der Masse der Schaltung verbinden, dann die Eingänge. Zulässige Spannung vorher am Gerät oder im Datenblatt nachsehen, sie hängt vom Nachbau ab.
4. **Apps ▸ Logikanalysator**, **Verbinden**, Gerät auswählen. Ohne Gerät: **Demo**.

## Aufnehmen

| | |
|---|---|
| Abtastrate | 20 kHz bis 24 MHz. Faustregel: mindestens das Vierfache der Bitrate, besser das Zehnfache |
| Werte | 1000 bis 500 Mio.; ein Byte je Wert im Arbeitsspeicher |
| Trigger | je Kanal low, high, ↑, ↓, ↕. Alle gewählten Bedingungen müssen im selben Abtastwert zutreffen. **Vorlauf**: Anteil der Aufnahme davor; kommt der Trigger früher, ist der Vorlauf kürzer |
| Meldung „USB kam nicht nach“ | Das Gerät hat fast keinen eigenen Speicher. Die Aufnahme endet an der Lücke, alles davor stimmt. Abhilfe: kleinere Rate, eigener USB-Anschluss ohne Hub |

## Ansehen und messen

- Mausrad dehnt die Zeitachse, mit Umschalt verschiebt es; Ziehen verschiebt. Null ist der Trigger, sonst der Anfang.
- Maus auf einem Kanal: Pegel, Pulsbreite, Periode, Frequenz, Tastgrad.
- **Cursor**: zwei Linien mit Abstand und Kehrwert; beim Ziehen rasten sie an Flanken des Kanals unter der Maus ein.
- Kanäle umbenennen oder ausblenden (×); Namen wie „SCL“ oder „CAN RX“ ordnet ein neuer Decoder von selbst zu.

## Decoder

| Decoder | Umfang |
|---|---|
| UART / RS-232 | Baudrate erkennen oder vorgeben, 5–9 Bit, Parität, invertiert |
| SPI | Modus 0–3, Bitfolge, Wortlänge, CS wahlweise |
| I²C | Adresse, Daten, ACK/NACK, Wiederholstart, Zusammenfassung je Übertragung |
| 1-Wire | Reset, ROM-Befehle mit CRC, Befehle des DS18B20 |
| CAN 2.0 | 11 und 29 Bit, Bitstopfen, CRC, ACK (Signal hinter dem Transceiver, kein CAN FD) |
| LIN | Kennung mit Parität, Daten, Prüfsumme |
| PWM | Tastgrad, Periode |
| WS2812 | Farben je LED |

Klick auf einen Decoder öffnet Einstellungen und Liste (Filter, CSV); Klick auf einen Eintrag zeigt die Stelle im Diagramm.

**Unterschied zu sigrok:** sigrok hat rund 130 Decoder (Python, GPL-3.0-or-later). Sie sind nicht enthalten; für weitere
Protokolle die Aufnahme als `.sr` speichern und in PulseView öffnen. Andere Geräte als FX2LP, analoge Kanäle und
Decoder, die auf anderen aufbauen, gibt es auch nicht.

## Dateien

| Format | Öffnen | Speichern |
|---|---|---|
| sigrok/PulseView `.sr` | ja | ja |
| VCD | ja | ja |
| rohe Bytes `.bin` (ein Byte je Wert) | ja, mit der eingestellten Rate | ja |
| CSV (nur Flanken) | – | Bereich zwischen den Cursorn, sonst das Bild |
| Workspace `logik_D0` … | – | wie CSV, höchstens 100 000 Werte |

## Firmware

Der Chip hat keine eigene; der Browser schreibt sie bei jeder Aufnahme ins RAM. Sie ist neu geschrieben nach dem „EZ-USB
Technical Reference Manual“ (Infineon 001-13670). Die Quellen von sigrok (`fx2lafw`, GPL) dienten nur als Beschreibung,
Code ist nicht übernommen. Anders als dort meldet sich das Gerät nicht neu an: eine Freigabe im Browser, ein Treiber.
Das GPIF tastet Port B ab und hält an, wenn der FIFO voll ist; die Firmware merkt sich das, daher ist jede Lücke bekannt.
Die ersten 2048 Byte verwirft die App: Es sind Reste der vorigen Aufnahme (am 30.12.2026 mit einem anderen FX2LP-Gerät gemessen).

## Am echten Gerät prüfen

1. Verbinden und mit 24 MHz 5 Mio. Werte aufnehmen: Kommt die Aufnahme ohne Meldung an?
2. Einen bekannten Takt (z. B. PWM 1 kHz) nacheinander an CH0 … CH7: Erscheint er am richtigen Kanal, stimmen Periode und Tastgrad?
3. UART oder I²C dekodieren und mit dem Bekannten vergleichen.
4. Trigger auf eine Flanke mit 50 % Vorlauf.
5. Während der Aufnahme abziehen und neu verbinden: Kommt eine Meldung, geht es danach weiter?
