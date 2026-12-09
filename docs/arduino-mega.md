# Arduino Mega 2560 als Hardware

Der Arduino Mega 2560 ist im Labor die Ein- und Ausgabe für reale Aufbauten, vor allem für den Schwebekörperversuch:
PC-Lüfter über PWM, Modellbau-Servo an einer Störklappe, analoger Höhensensor. Das Modell rechnet im Browser (**Echtzeit**),
der Mega liefert die Messwerte und setzt die Ausgänge. Modelle laufen auf dem Mega selbst nicht (8 KB RAM, kein FPU;
Begründung in [entscheidungen.md](entscheidungen.md), 7.12.2026). **Aufzeichnen** (Messen in den Speicher) geht, bis 1500 Werte
(Abtastrate 1000 Hz geteilt durch eine ganze Zahl, mal Zahl der Eingänge höchstens 4000 Hz).

## Einrichten

1. Mega mit dem normalen USB-Kabel anschließen. Ein Programmer ist nicht nötig.
2. **Hardware ▸ Firmware installieren**, Board „Arduino Mega 2560“, **Installieren**, den Port des Mega wählen.
   Die App spricht über Web Serial mit dem Arduino-Bootloader, der schon auf dem Board ist (wie „Hochladen“ in der
   Arduino-IDE): Reset, schreiben, zurücklesen und vergleichen, starten. Die Arduino-IDE muss dabei geschlossen sein.
3. Im Modell im Reiter **Hardware** unter **Zielhardware** „Arduino Mega 2560“ wählen. Die Hardware-Blöcke prüfen ihre Pins dann gegen den Mega.
4. **Hardware ▸ Verbinden** oder gleich **Echtzeit**: Ohne Verbindung öffnet sich die Portauswahl. Der Mega startet
   beim Öffnen neu und meldet sich nach knapp einer Sekunde selbst mit seinem Board und der Fassung der Firmware
   (gemessen 0,95 s). Bis dahin schickt die App nichts: Ein Byte während des Bootloaders hielte ihn fest.
5. Zum Ausprobieren ohne Verdrahtung: Beispiel `mega-blink` öffnen, **Echtzeit**: Die LED „L“ an Pin 13 blinkt mit 1 Hz
   bis **Stopp** („Endzeit unbestimmt“). Für 5 Hz die Periode des Pulses auf 0,2 s stellen.

## Pins

| Funktion | Pins | Hinweise |
|---|---|---|
| Digitaler Ein-/Ausgang | D2 … D53, A0 … A15 | 0 und 1 sind die Verbindung zum Browser. Pull-up geht, Pull-down nicht |
| Analoger Eingang | A0 … A15 | 10 Bit, Referenz AVcc (5 V), wie `analogRead`; auf 0 … 4095 hochgerechnet (Schritte von 4), damit Modelle auf jedem Board gleich rechnen |
| PWM-Ausgang | D4, D13 (Timer 0) · D11, D12 (Timer 1) · D9, D10 (Timer 2) · D2, D3, D5 (Timer 3) · D6, D7, D8 (Timer 4) · D44, D45, D46 (Timer 5) | Wie `analogWrite`, siehe unten. Je Timer eine Frequenz |
| Modellbau-Servo | jeder digitale Pin, höchstens 8 | Pulse aus Timer 5 (wie die Arduino-Servo-Bibliothek): Mit Servos gehen D44, D45, D46 nicht als PWM |
| Drehzahl (Pulszähler) | D2, D3, D18, D19, D20, D21 (externe Interrupts) | Block „Drehzahl (Pulszähler)“: zählt steigende Flanken (Pull-up an), Ausgang in 1/min. Am ESP32-S3 und STM32G431 noch nicht |
| Inkrementalgeber, RGB-LED | – | nur ESP32-S3 |

### Pinnamen

Die App zeigt die Pins wie auf der Platine: auf dem Block („AI A0“, „PWM D11“), in der Pin-Auswahl des
Eigenschaftenfensters mit Port des ATmega2560 und Timer („D11 · PB5 · Timer 1, 490 Hz“, „A0 · PF0“), im IO-Monitor und
in den Meldungen. Die Auswahl bietet nur Pins an, die die Funktion können; PWM-Pins stehen nach Timer gruppiert. Im
Modell steht weiter die Pinnummer des Arduino (A0 = 54 … A15 = 69, D11 = 11), alte Modelle bleiben gültig.

| Pin | Port | | Pin | Port | | Pin | Port |
|---|---|---|---|---|---|---|---|
| D2 | PE4 (Timer 3) | | D9 | PH6 (Timer 2) | | D44 | PL5 (Timer 5) |
| D3 | PE5 (Timer 3) | | D10 | PB4 (Timer 2) | | D45 | PL4 (Timer 5) |
| D4 | PG5 (Timer 0) | | D11 | PB5 (Timer 1) | | D46 | PL3 (Timer 5) |
| D5 | PE3 (Timer 3) | | D12 | PB6 (Timer 1) | | A0 … A7 | PF0 … PF7 |
| D6 | PH3 (Timer 4) | | D13 | PB7 (Timer 0, LED „L“) | | A8 … A15 | PK0 … PK7 |
| D7 | PH4 (Timer 4) | | D18 … D21 | PD3 … PD0 | | D22 … D29 | PA0 … PA7 |
| D8 | PH5 (Timer 4) | | D20, D21 | auch SDA, SCL | | D30 … D37 | PC7 … PC0 |

### PWM wie beim Arduino

Frequenz **0** (Standard im Block „PWM-Ausgang“) verhält sich wie `analogWrite` im Arduino-Kern (`init()` in wiring.c,
Teiler 64, 8 Bit):

| Timer | Pins | Standard | Eigene Frequenz |
|---|---|---|---|
| 0 | D4, D13 | Fast-PWM 976,6 Hz | nein (Timer 0 zählt `millis()`) |
| 2 | D9, D10 | phasenkorrekt 490,2 Hz | nein (8-Bit-Timer) |
| 1, 3, 4, 5 | D11, D12 · D2, D3, D5 · D6, D7, D8 · D44, D45, D46 | phasenkorrekt 490,2 Hz | 1 Hz … 40 kHz |

- Der Eingang des Blocks bleibt 0 … 4095 wie auf den anderen Boards. Beim Standard rundet die Firmware auf 8 Bit:
  `(v · 255 + 2047) / 4095`, also 0 → 0 und 4095 → 255. Wie bei `analogWrite` ist 0 dauernd LOW und 255 dauernd HIGH
  (kein kurzer Puls).
- Eine eigene Frequenz gilt für alle Pins dieses Timers. Steht an D11 25000 Hz, läuft auch D12 mit 25 kHz; die App
  meldet es, wenn ein anderer Block am selben Timer etwas anderes will.
- Test als Beispiel: `web/test/mega-pins.test.ts` (Pinnamen, Timer und Frequenzen, Rundung 0/255).

## Anschlussplan Schwebekörper (DFRS_Strecke_26a)

Vorlage ist Klaus' Simulink-Modell `DFRS_Strecke_26a.slx` (9.12.2026; ersetzt `DFRS_Strecke_21b_red.slx` als Quelle für die
Pins). Ausgelesen ohne MATLAB (die `.slx` ist ein ZIP, Blöcke in `simulink/systems/system_root.xml`):

| Simulink 26a | Pin | MatPerfekt (`examples/schwebekörper/handbetrieb`) |
|---|---|---|
| Analog Input, uint16 → Gain 0,0674 → Display „Höhe h [cm]“, To Workspace `h` | A0 | Analoger Eingang (Max 1023) → Gain 0,0674 → „Höhe h in cm“, `h` |
| Slider Gain „Ventilatorleistung [%]“ 0 … 100, Start 20 → Gain 2,55 → PWM (490,2 Hz) | D5 | Schieber 0 … 100 %, Start 20 → · 2,55 → · 4095/255 → PWM-Ausgang (Standardfrequenz 490 Hz) |
| Constant 1 / Constant 0 → Manual Switch „Schalter Ventilator Ein/Aus“ (oben, also 1) → Digital Output | **D4** | Konstanten 1/0 → Handschalter (Start oben = ein) → Digitaler Ausgang „Relais Ventilator D4“ |
| Slider Gain „Klappenposition [°]“ 0 … 90, Start 30 + Constant „Kalibrierung“ 90 → Standard Servo Write | D9 | Schieber 0 … 90°, Start 30 + „Kalibrierung Klappe“ (Schieber 0 … 180°, Start 90) → Modellbau-Servo 544 … 2400 µs |
| Abtastzeit 0,1 s, Stoppzeit inf | – | Schrittweite 0,1 s, „Endzeit unbestimmt“ |

Unterschiede zur bisherigen Annahme (nach 21b, bis 9.12.):

- **Relais D4:** Der Ventilator bekommt nur Strom, wenn D4 = 1 ist. In 26a steht der Schalter beim Start auf Ein. In
  `handbetrieb`, `kennlinie-luefter`, `kennlinie-klappe` fehlte das Relais, in `praktikum-dfrs-strecke` stand der Schalter auf Aus:
  Darum lief der Ventilator nicht. Jetzt schalten alle Mega-Beispiele D4 ein (Test prüft es); Stopp schaltet es wieder aus.
- **Servo:** Simulink „Standard Servo Write“ und die Arduino-Servo-Bibliothek setzen 0 … 180° auf 544 … 2400 µs um
  (`map(Winkel, 0, 180, 544, 2400)`). MatPerfekt nahm 1000 … 2000 µs, das Servo drehte nur gut die Hälfte. Neuer Standard des
  Blocks: 544 … 2400 µs (MinPuls/MaxPuls), 90° = 1472 µs. Die Firmware bekommt die Pulsbreiten von der App, sie bleibt gleich.
- **Kalibrierung:** Die Klappe sitzt bei Servo 90°: 26a addiert 90° zur Klappenposition. Statt „Trimmung Klappe“ (−30 … +90°,
  Start 0) heißt der Schieber jetzt „Kalibrierung Klappe“, 0 … 180°, Start 90. Die Anzeige „Klappenposition φ“ und `phi` zeigen
  wie in 26a den Winkel am Servo (90 … 180°).
- **Sensor:** 26a nennt das Signal Höhe h und rechnet mit 0,0674 cm je Stufe (vorher 5/1023 · 13,8 = 0,06745 als „Abstand y“).

Ergänzt gegenüber 26a, von Klaus bestätigt (9.12.2026): Tasten (↑/↓, Bild↑/Bild↓) und Schritte von 1 % bzw. 1° an den
Schiebern, „Kalibrierung Klappe“ als Schieber 0 … 180° (26a: Konstante 90), Scope „Verlauf“, in den Kennlinien Stufen von 10 %,
T_Σ 4 s, Mittelung 1 s, Abstand 5 cm. **y_Max = 69 cm** (Klaus, 9.12.2026; zuerst 65 cm genannt, korrigiert): Mit dem Abstand
5 cm erhöhen die Kennlinien u ab etwa 64 cm nicht weiter. 69 cm ist zugleich das Ende des Messbereichs (1023 · 0,0674 = 68,95 cm). Das alte Beispiel `kennlinie-schwebekoerper` (PWM 0 … 4095 → A0 in %)
ist gelöscht; es ersetzt `kennlinie-luefter`.

`schwebekoerper-mega` (PI-Regler im Browser) bleibt bei der Höhe in Prozent, weil der Regler darauf eingestellt ist; Relais,
Servo und Kalibrierung wie oben. Der Reglerausgang ist wie in `regelkreis` in Prozent (−100 … +100), Arbeitspunkt 20 % dazu, die Verstärkung
4095/100 macht daraus den PWM-Wert für D5.

```text
                    Arduino Mega 2560
                 +---------------------+
 Höhensensor --->| A0 (PF0)            |   Sensor 0 … 5 V, Versorgung 5 V vom Mega
 (Analogausgang) |                     |
                 | D4 (PG5) ---------->|---> Relais des Ventilators (1 = Strom ein)
                 | D5 (PE3, Timer 3) ->|---> PWM-Eingang des Ventilators, 490 Hz
                 | D9  ----------------|---> Signal des Servos (gelb/weiß)
                 | GND ----------------|---+--- GND Ventilator-Netzteil (12 V)
                 +---------------------+   +--- GND Servo-Versorgung (5 V, mind. 1 A)
```

- Ventilator mit 12 V aus eigenem Netzteil über das Relais an D4; PWM-Signal und GND gehen an den Mega.
- Servo aus eigener 5-V-Quelle (zieht beim Anlaufen über 500 mA, der USB-Anschluss bricht sonst ein). GND gemeinsam.
- PWM wie beim Arduino mit 490 Hz (wie in 26a). Pfeift ein 4-Pin-Lüfter oder läuft er unten nicht sauber, am PWM-Block die
  Frequenz auf 25000 stellen (geht an D5, Timer 3; D2 und D3 laufen dann mit derselben Frequenz).

Der Servo-Block nimmt den Winkel 0 … 180° und macht daraus Pulse von 0,544 … 2,4 ms alle 20 ms (wie die Arduino-Servo-Bibliothek).
Bis zum ersten Wert und wenn der Browser schweigt (0,5 s), kommen keine Pulse: Die Klappe bleibt stehen, statt gegen den
Anschlag zu fahren. **Stopp** gibt alle Pins frei: Relais und PWM aus, Servo ohne Pulse.

## Anschlussplan DFRS-Strecke (Verdichter, Praktikum)

Beispiel `schwebekörper/praktikum-dfrs-strecke` (Nachbau von `DFRS_Strecke_21b_red.slx`, alles auf einer Ebene):

| Pin | Block | Signal | Umrechnung wie im Original |
|---|---|---|---|
| A0 (54) | Analoger Eingang, Max 1023 | Abstand y (UB800) | · 5/1023 V · 13,8 → cm |
| A1 (55) | Analoger Eingang, Max 1023 | Druck p2 nach dem Verdichter (SDP1108-R) | · 5/1023 · 132,63 − 30,5 → Pa |
| A2 (56) | Analoger Eingang, Max 1023 | Druck p1 vor dem Verdichter | wie p2, dann · (−1): Saugseite negativ |
| A3 (57) | Analoger Eingang, Max 1023 | Luftmassenstrom m1 (HFM5) | · 5/1023 V → Kennlinie → kg/h |
| D2 | – | Tacho | im Praktikum bewusst nicht ausgewertet (Block „Drehzahl (Pulszähler)“ ginge an D2) |
| D4 | Digitaler Ausgang | Relais Motor (Ein/Aus) | Handschalter, startet auf Ein wie in 26a (Doppelklick: aus) |
| D5 | PWM-Ausgang, 490 Hz | Lüfter/Verdichter u in % | · 2,55 (0…255) · 4095/255 |
| D9 | Modellbau-Servo, 544 … 2400 µs | Klappe φ in Grad | Praktikumsstellungen 0°, 30°, 60° (Bild auf/ab), Start 0°, plus Kalibrierung 90° wie in 26a |

Im Reiter **Hardware**: Zielhardware Arduino Mega, **Verbinden**, dann **Echtzeit**. „Endzeit unbestimmt“ ist an:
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
