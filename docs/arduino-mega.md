# Arduino Mega 2560 als Hardware

Der Arduino Mega 2560 ist im Labor die Ein- und Ausgabe für reale Aufbauten, vor allem für den Schwebekörperversuch:
PC-Lüfter über PWM, Modellbau-Servo an einer Störklappe, analoger Höhensensor. Das Modell rechnet im Browser (**Echtzeit**),
der Mega liefert die Messwerte und setzt die Ausgänge. Modelle laufen auf dem Mega selbst nicht (8 KB RAM, kein FPU;
Begründung in [entscheidungen.md](entscheidungen.md), 7.12.2026). **Aufzeichnen** (Messen in den Speicher) geht, bis 1500 Werte
(Abtastrate 1000 Hz geteilt durch eine ganze Zahl, mal Zahl der Eingänge höchstens 4000 Hz).

## Einrichten

1. Mega mit dem normalen USB-Kabel anschließen. Ein Programmer ist nicht nötig.
2. **Gerät ▸ Firmware installieren**, Board „Arduino Mega 2560“, **Installieren**, den Port des Mega wählen.
   Die App spricht über Web Serial mit dem Arduino-Bootloader, der schon auf dem Board ist (wie „Hochladen“ in der
   Arduino-IDE): Reset, schreiben, zurücklesen und vergleichen, starten. Die Arduino-IDE muss dabei geschlossen sein.
3. Im Modell im Reiter **Simulation mit Hardware** unter **Zielhardware** „Arduino Mega 2560“ wählen. Die Hardware-Blöcke prüfen ihre Pins dann gegen den Mega.
4. **Gerät ▸ Arduino verbinden** oder gleich **Echtzeit**: Ohne Verbindung öffnet sich die Portauswahl. Der Mega startet
   beim Öffnen neu und meldet sich nach knapp einer Sekunde selbst mit seinem Board und der Fassung der Firmware
   (gemessen 0,95 s). Bis dahin schickt die App nichts: Ein Byte während des Bootloaders hielte ihn fest.
5. Zum Ausprobieren ohne Verdrahtung: Beispiel `mega-blink` öffnen, **Echtzeit**: Die LED „L“ an Pin 13 blinkt mit 1 Hz
   bis **Stopp** („Endzeit unbestimmt“). Für 5 Hz die Periode des Pulses auf 0,2 s stellen.

## Pins

| Funktion | Pins | Hinweise |
|---|---|---|
| Digitaler Ein-/Ausgang | 2 … 53, A0 … A15 (= 54 … 69) | 0 und 1 sind die Verbindung zum Browser. Pull-up geht, Pull-down nicht |
| Analoger Eingang | A0 … A15 = Pin **54 … 69** | 10 Bit, auf 0 … 4095 hochgerechnet (Schritte von 4), damit Modelle auf jedem Board gleich rechnen |
| PWM-Ausgang | 11, 12 (Timer 1) · 2, 3, 5 (Timer 3) · 6, 7, 8 (Timer 4) · 44, 45, 46 (Timer 5) | 1 Hz … 40 kHz, je Timer eine Frequenz. Eingang 0 … 4095; bei 25 kHz gut 8 Bit Auflösung |
| Modellbau-Servo | jeder digitale Pin, höchstens 8 | Pulse aus Timer 5 (wie die Arduino-Servo-Bibliothek): Mit Servos gehen 44, 45, 46 nicht als PWM |
| Drehzahl (Pulszähler) | 2, 3, 18, 19, 20, 21 (externe Interrupts) | Block „Drehzahl (Pulszähler)“: zählt steigende Flanken (Pull-up an), Ausgang in 1/min. Am ESP32-S3 und STM32G431 noch nicht |
| Inkrementalgeber, RGB-LED | – | nur ESP32-S3 |

## Anschlussplan Schwebekörper

Klappe: Die Mechanik hat nicht immer eine genaue Nullstellung. In beiden Schwebekörper-Beispielen addiert „Trimmung Klappe“
(Schieber, −30 … +90°, Start 0) einen festen Winkel vor dem Servo; einmal am Aufbau einstellen, dann Modell speichern.


Beispiel `modelle/schwebekoerper-mega`: PI-Regler im Browser, Höhe in Prozent, Störklappe von Hand.

```text
                    Arduino Mega 2560
                 +---------------------+
 Höhensensor --->| A0 (Pin 54)         |   Sensor 0 … 5 V, Versorgung 5 V vom Mega
 (Analogausgang) |                     |
                 | D11 (Timer 1) ----->|---> PWM-Eingang des 4-Pin-Lüfters (blaue Ader), 25 kHz
                 | D9  ----------------|---> Signal des Servos (gelb/weiß)
                 | GND ----------------|---+--- GND Lüfter-Netzteil (12 V)
                 +---------------------+   +--- GND Servo-Versorgung (5 V, mind. 1 A)
```

- Lüfter mit 12 V aus eigenem Netzteil; nur das PWM-Signal und GND gehen an den Mega. Der PWM-Eingang von 4-Pin-Lüftern
  hat einen eigenen Pull-up und verträgt die 5 V des Mega.
- Servo aus eigener 5-V-Quelle (zieht beim Anlaufen über 500 mA, der USB-Anschluss bricht sonst ein). GND gemeinsam.
- Lüfter mit 3-Pin-Anschluss: über einen Logic-Level-MOSFET schalten, dann Frequenz z. B. 100 Hz statt 25 kHz.

Der Servo-Block nimmt den Winkel 0 … 180° (im Beispiel 0 … 90° am Schieberegler „Klappe“) und macht daraus Pulse von
1,0 … 2,0 ms alle 20 ms. Bis zum ersten Wert und wenn der Browser schweigt (0,5 s), kommen keine Pulse: Die Klappe bleibt
stehen, statt gegen den Anschlag zu fahren.

## Anschlussplan DFRS-Strecke (Verdichter, Praktikum)

Beispiel `modelle/praktikum-dfrs-strecke` (Nachbau von `DFRS_Strecke_21b_red.slx`, alles auf einer Ebene):

| Pin | Block | Signal | Umrechnung wie im Original |
|---|---|---|---|
| A0 (54) | Analoger Eingang, Max 1023 | Abstand y (UB800) | · 5/1023 V · 13,8 → cm |
| A1 (55) | Analoger Eingang, Max 1023 | Druck p2 nach dem Verdichter (SDP1108-R) | · 5/1023 · 132,63 − 30,5 → Pa |
| A2 (56) | Analoger Eingang, Max 1023 | Druck p1 vor dem Verdichter | wie p2, dann · (−1): Saugseite negativ |
| A3 (57) | Analoger Eingang, Max 1023 | Luftmassenstrom m1 (HFM5) | · 5/1023 V → Kennlinie → kg/h |
| D2 | – | Tacho | im Praktikum bewusst nicht ausgewertet (Block „Drehzahl (Pulszähler)“ ginge an D2) |
| D4 | Digitaler Ausgang | Relais Motor (Ein/Aus) | Handschalter |
| D5 | PWM-Ausgang, 490 Hz | Lüfter/Verdichter u in % | · 2,55 (0…255) · 4095/255 |
| D9 | Modellbau-Servo | Klappe φ in Grad | Praktikumsstellungen 0°, 30°, 60° (Bild auf/ab), Start 0° |

Im Ribbon **Simulation mit Hardware**: Zielhardware Arduino Mega, **Verbinden**, dann **Echtzeit**. „Endzeit unbestimmt“ ist an:
Der Lauf endet mit Stopp (im Original Stoppzeit inf).

## Verbindung

Dieselben Nachrichten wie beim ESP32-S3 und STM32G431 ([protocol.md](protocol.md)), über die serielle Schnittstelle mit 500000 Baud und mit
CRC-16 hinter jedem Rahmen. Flashen läuft mit 115200 Baud, die der Bootloader erwartet.

## Am Board prüfen

`npm run test:hw:mega` (im Ordner `web`, Windows, Mega am USB) gibt den Mega im frischen Edge-Profil frei und prüft über
dieselben Wege wie die App (`Monitor`, `Realtime`): INFO und Fassung, Pins, A0…A3, LED an Pin 13, PWM an Pin 11
(1 s 5 %, dann 0), Servo an Pin 9 ohne Last, Pulszähler an Pin 2, Aufzeichnen im Ringpuffer, Blinken in Echtzeit
(Puls → Pin 13, 1 Hz und 5 Hz) und die offenen Analogeingänge (`noise`, `hum`). Relais (Pin 4) und Lüfter (Pin 5) bleiben
unberührt. `node test/hw-mega.mjs flash` schreibt vorher die mitgelieferte Firmware, `blink=15` lässt je 15 s blinken,
`HW_HEADLESS=0` zeigt das Fenster. Ergebnis am 7.12.2026 (Mega 2560 mit 16U2, Firmware 4cb58021): alles bestanden,
Flashen mit Prüfen 4,7 s, Meldung 0,95 s nach dem Öffnen, Blinken 15 von 15 bzw. 75 von 75 Perioden.

### Offene Analogeingänge

Ein offener Eingang zeigt kein thermisches Rauschen: Das läge weit unter einer Stufe (4,9 mV bei 10 Bit und 5 V).
Der Pin ist ein hochohmiger, schwebender Knoten. Der Wandler lädt bei jeder Messung seinen Abtastkondensator (14 pF) über
den Multiplexer, und ein offener Pin übernimmt dabei die Ladung des vorher gemessenen Kanals. Gemessen (A0…A15 offen,
5 s mit 200 Hz, 10-Bit-Werte): alle Kanäle gleich, Mittel 108…114, Streuung ±31, Korrelation mit dem Vorgänger 1,00;
die Werte fallen nach dem Start langsam von etwa 400 auf etwa 100 (Ladung fließt ab). A0 allein mit 1000 Hz: ein
kleines 50-Hz-Brummen (1,7 Stufen, 16 × Median des Spektrums), sonst langsame Drift. Folge für Versuche: unbenutzte
Eingänge nicht auswerten; ein Sensor mit kleinem Innenwiderstand (unter 10 kΩ) treibt seinen Kanal sauber.
