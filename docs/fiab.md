# Factory in a Box

Die Sensoren und Aktuatoren der Factory in a Box (FiaB) als Blöcke in MatPerfekt. Das Modell rechnet im Browser, die
Factory Control Unit (FCU) hängt über USB-C daran. Die Blöcke lesen und schreiben das Registermodell der FCU, dasselbe, das
Modbus, OPC UA und die Weboberfläche der FCU benutzen.

> **HW-Test ausstehend.** Geprüft gegen eine nachgebildete FCU und im Host-Test der Firmware, noch nicht an der Anlage.
> Prüfliste: [unten](#an-der-anlage-prüfen).

- App: `web/src/engine/fiab.ts` (Blöcke, Register, Umrechnung), `web/src/ui/monitor.ts` (Verbindung), Protokoll: [protocol.md](protocol.md#registermodell-factory-in-a-box)
- Firmware: Repo factory_in_a_box, `firmware_factory_control_unit/src/usb_registers.hpp`, dort `docs/webusb.md`
- Tests: `web/test/fiab.test.ts`, `web/test/e2e-fiab.mjs`, Firmware `tests/host/usb_registers_test.cpp`

## Benutzen

1. FCU mit USB-C am Rechner anschließen, Chrome oder Edge nehmen. Ein Treiber ist nicht nötig.
2. Blöcke der Gruppe **Factory in a Box** ins Modell setzen. Die Zielhardware stellt sich auf „Factory in a Box (FCU)“, solange keine andere gewählt ist.
3. **Echtzeit** starten und beim ersten Mal „FactoryControl Unit“ auswählen.

Ohne Gerät liefern die Sensoren ihre Testwerte, die Aktuatoren werden aufgezeichnet. „Auf Gerät“ und „Aufzeichnen“ gehen
mit der FCU nicht. Blöcke für Pins (Digitaler Eingang, PWM …) und FiaB-Blöcke schließen sich in einem Lauf aus.

**Sicherheit:** Bei Stopp, nach 0,5 s ohne Werte (Browser abgestürzt) und beim Abziehen des Kabels setzt die FCU die
Ausgänge des Modells selbst auf den sicheren Wert (Spalte „Stopp“). Das ersetzt keinen Not-Halt. Steuert das SPS-Programm
der FCU die Ausgänge (Steuerquelle IEC 61131), lehnt sie das Schreiben ab; die Meldung steht unter „Hardware“.

Andere Teilnehmer (Weboberfläche, Modbus) dürfen gleichzeitig schreiben: Die FCU übernimmt aus dem Modell nur Werte, die
sich ändern. Es gilt, wer zuletzt geschrieben hat.

## Aktuatoren

Jeden gibt es nur einmal je Modell. Die Umrichter-Blöcke schließen den Block des Motors aus, den sie antreiben.

| Block | Eingang | Register | Stopp |
|---|---|---|---|
| Ventil 1, 2, 3, Vakuumventil, Vakuumpumpe | ab 0,5 an | 20 … 24 | aus |
| Förderband, Kompressor | Tastgrad 0 … 100 % | 40, 41 | 0 |
| Stepper Freigabe | ab 0,5 an | 60 | aus |
| Stepper 1/2 Zielposition | Schritte | 61/62, 65/66 | fährt die letzte Position noch an |
| Stepper 1/2 Referenzfahrt | Wechsel auf 1 startet | 69, 70 | läuft zu Ende |
| Lichtstreifen | Muster 0 … 4 (aus, rot, gelb, grün, blau/weiß) | 100 | aus |
| Einzel-LED | Farbe 0 … 7 | 101 | aus |
| RoArm Mission, Malibotti Mission | Nummer, 0: kein Auftrag | 110, 111 | läuft zu Ende |
| Umrichter Förderband, Umrichter Kompressor | Ein, Sollwert -100 … 100 % von P2000 | 300 … 302, 200 … 202 | AUS1 (Rampe), Sollwert 0 |

- **Stepper:** Eine Achse fährt nur mit Freigabe und nach erfolgreicher Referenzfahrt. Die Referenzfahrt setzt das Ziel auf 0; danach fährt die Achse erst, wenn sich ihr Sollwert ändert. Geschwindigkeit und Rampe stehen in der Weboberfläche der FCU („Schrittmotoren“); die Register 63/64 und 67/68 wertet die Firmware nicht aus.
- **Missionen:** Steht beim Start schon eine Nummer am Eingang, beginnt die Mission sofort. Dieselbe Mission noch einmal: erst 0, dann wieder die Nummer.
- **Umrichter:** Er muss über Feldbus gesteuert werden (P0700 = 5, P1000 = 5), einmal einzustellen mit dem Verschaltungsmakro 11. Der Block schaltet den Umrichter als Antrieb des Motors ein (Register 300 bzw. 200 = 1), und das bleibt nach Stopp so, damit der Motor über die Rampe ausläuft. Solange wirkt der Block Förderband bzw. Kompressor nicht; zurück mit Register 300 bzw. 200 = 0 in der Weboberfläche.

## Sensoren

| Block | Ausgänge | Register (Input) |
|---|---|---|
| Lichtschranke 1, 2 | 1: unterbrochen | 180, 181 |
| Digitaleingang 1, 2 | Pegel (nur Platine Revision 3) | 185, 186 |
| Drucksensor | Rohwert | 200 |
| Waage | Gewicht, Fehler | 220 … 222 |
| Stepper 1/2 Istwerte | Position, fährt, am Ziel, referenziert, Fehler | 240 … 242, 243 … 245 |
| Versorgung | U in V, I in A, P in W | 110, 112, 113 |
| Prozessortemperatur | °C | 12 |
| Blockerkennung | Fach, Zähler | 160, 161 |
| RoArm Istwerte | Auftrag, fährt, Fehler | Holding 110, 250 |
| RoArm Gelenkwinkel | G1 … G6 in Grad | 252 … 257 |
| Malibotti Istwerte | Auftrag, verbunden, fährt, Fehler | Holding 111, 260 |
| Umrichter Istwerte (Förderband, Kompressor) | Frequenz in Hz, Drehzahl in 1/min, Strom in A, Moment in Nm, Störung, Warnung | 303 … 313, 273 … 283 |
| Wägetransmitter | Netto, Brutto, stabil | 406 … 410 |
| IO-Link-Lichtschranke | Q1, Q2, Pegel, Zustand | 500, 501, 503 |

„Auftrag“: über 0 läuft diese Mission, 0 heißt fertig, unter 0 steht der Fehlercode. Umrichter, Wägetransmitter und
IO-Link-Lichtschranke sind Geräte, die die FCU simuliert. Die Werte kommen alle 10 ms. Einen Abstandssensor (ToF) gibt es auf
Revision 3 nicht, darum keinen Block.

## Firmware

Nötig ist die FCU-Firmware **0.2.0** oder neuer. Ältere haben keine WebUSB-Schnittstelle: Das Gerät erscheint dann nicht in der
Auswahl. Die App bringt sie nicht mit, weil jedes Bild Zertifikate und Schlüssel seines Geräts enthält. Im Ordner
`firmware_factory_control_unit`, mit ST-LINK an der FCU:

```powershell
dotnet run --project builder -- PipelineFlash -- --preset rev3
```

Ohne ST-LINK über USB-C (BOOT0 auf 1, Reset): siehe `docs/build-process.md` dort.

## An der Anlage prüfen

1. FCU flashen und mit USB-C verbinden. Netzwerk über USB und der COM-Port für Modbus RTU müssen weiter gehen.
2. Im Gerätemanager steht „FactoryControl WebUSB“ ohne Warnzeichen (Windows bindet WinUSB selbst).
3. Modell nur mit Sensoren: Lichtschranken unterbrechen, Versorgungsspannung mit der Weboberfläche vergleichen.
4. Ventil 1 und Einzel-LED schalten, dann Stopp: beide aus.
5. Förderband mit 30 % laufen lassen und das USB-Kabel ziehen: Das Band muss stehen bleiben.
6. Noch einmal, diesmal den Browser-Tab schließen: Band steht nach höchstens 0,5 s.
7. Stepper mit freiem Fahrweg: Freigabe, Referenzfahrt, kleine Zielposition.
8. Roboter und Umrichter zuletzt, Arbeitsraum frei.
