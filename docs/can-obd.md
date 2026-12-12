# CAN: Modus OBD-2 (Fahrzeugdiagnose)

Fahrzeugdiagnose über den OBD-2-Stecker mit einem CAN-Adapter: **CAN ▸ Modus ▸ OBD-2** in einer CAN-Messung. Bedient wird im
orangen Reiter **OBD-2** ganz rechts. Grundlage ist die Diagnoseschicht ([can-diagnose.md](can-diagnose.md)).

**Bisher nur am virtuellen Fahrzeug geprüft, an keinem echten.**

## Ausprobieren ohne Fahrzeug

1. Start ▸ Neu ▸ CAN-Messung, dann CAN ▸ Modus ▸ OBD-2
2. Reiter OBD-2 ▸ **Virtuelles Fahrzeug**, dann CAN ▸ **Start**
3. Reiter OBD-2 ▸ **Steuergeräte suchen**, **Fehler lesen**, **Live-Daten**
4. Rechts als Fahrzeug „Virtuelles Fahrzeug“ wählen: **Fahrzeugscan** und die Einstellung „Komfortblinken“

## Am Fahrzeug

- Kanal mit echtem Adapter anlegen, „nur mithören“ ausschalten (Diagnose muss fragen), Bitrate 500 kbit/s, sonst 250.
  Eine falsche Bitrate stört den Bus; MatPerfekt probiert deshalb keine durch.
- Zündung an, Fahrzeug steht. Nicht während der Fahrt bedienen.

| Befehl | Was passiert |
|---|---|
| Steuergeräte suchen | Anfrage an alle mit 11 Bit (7DFh), ohne Antwort mit 29 Bit (18DB33F1h); je Gerät Name, Fahrgestellnummer, Kalibrierung, unterstützte Messwerte |
| Fehler lesen | gespeicherte, anstehende und permanente Fehler (Dienste 03, 07, 0A) |
| Momentaufnahme | Messwerte aus dem Augenblick, in dem der Fehler gespeichert wurde (Dienst 02) |
| Überwachung | Ergebnisse der laufenden Überwachung mit Minimum und Maximum (Dienst 06), auch bevor ein Fehler gespeichert wird |
| Fehler löschen | Dienst 04, mit Nachfrage; permanente Fehler bleiben, bis das Fahrzeug sie selbst löscht |
| Live-Daten | liest die angekreuzten Messwerte zyklisch (Dienst 01), mit Minimum und Maximum |
| Fahrzeugscan | Steuergeräte der Vorlage und weitere auf 700h … 769h: Teilenummer, Namen, Fehler. Sendet nur die Dienste 22, 19 und 3E |
| Scan speichern | `fahrzeug-….scan.diag.json` im Projekt, selbst wieder als Vorlage nutzbar. Enthält die Fahrgestellnummer: nicht veröffentlichen |

## Schreiben: nur mit Nachfrage

Jeder Dienst, der etwas verändert, wird ohne Bestätigung abgelehnt, auch im Code (`DiagClient.request`). Eine Einstellung
wird so geschrieben: alten Wert lesen, Nachfrage mit Gerät, Dienst, altem und neuem Wert, alten Wert als `sicherung-….json`
ins Projekt, schreiben, zurücklesen. Hat sich der Wert inzwischen geändert, wird nichts geschrieben.

Nie geschrieben wird
- an sicherheitsrelevanten Steuergeräten (Airbag, Bremse, Lenkung, Fahrerassistenz, Wegfahrsperre), auch wenn eine Vorlage
  die Sperre nicht nennt,
- an Steuergeräten, die erst der Scan gefunden hat,
- an Fahrzeugen mit SFD oder SFD2 in der Vorlage: Die Freischaltung gibt der Hersteller, MatPerfekt umgeht sie nicht,
- auf Kanälen mit „nur mithören“ oder „Senden gesperrt“.

## Fahrzeugvorlagen

`*.diag.json` (Format `matperfekt-diag/1`), mitgeliefert aus `examples/fahrzeuge/`: SEAT Alhambra 7N (2020), VW ID.7 (2027) und
das virtuelle Fahrzeug; eigene liegen im Projekt. Eine Einstellung ist bedienbar, wenn das Steuergerät `anfrage` und `antwort`
hat und der Eintrag `kennung` (DID der Codierung, hex), `byte`, `bit`, `werte` und `quelle`. Beim Alhambra fehlen für die
Sprechtaste noch die Kennungen; die Ansicht nennt den Grund.

In der Messung: `"obd": { "kanal": "", "vorlage": "VIRTUELL", "pids": [12, 13, 5], "zyklusMs": 500 }` (`vorlage`: `VIRTUELL`,
`ALHAMBRA`, `ID7` oder eine Datei; `pids` dezimal).

## Block „OBD-PID lesen“

Der Block unter **Hardware** bringt einen Messwert ins Modell. Er fragt in **Echtzeit** im Browser über den
Kanal des CAN-Hubs, auch das virtuelle Fahrzeug einer laufenden CAN-Messung. Bei „Simulieren“ antwortet niemand
(Fehler 1), auf dem Gerät läuft er nicht.

| Parameter | Bedeutung |
|---|---|
| PID | Messwert hex, Liste unten. Andere PIDs lehnt der Block ab, weil ihre Formel nicht belegt ist |
| Steuergeraet | Kennung seiner Antwort hex: 7E8 (meist der Motor) … 7EF, bei 29 Bit 18DAF1xx |
| Periode | Abstand der Anfragen in s |
| Anfangswert, Kanal | Wert bis zur ersten Antwort; Kanal im Hub, leer: der erste |

Ausgang 1 ist der Wert in seiner Einheit, Ausgang 2 der Fehler: 0 in Ordnung, 1 keine Antwort innerhalb 1 s, sonst der
Ablehnungsgrund des Steuergeräts (z. B. 18 = 12h). Bei Fehlern bleibt der Wert stehen. Mehrere Blöcke am selben Steuergerät
fragen nacheinander; viele kurze Perioden bremsen sich also. Live-Daten der Ansicht nicht gleichzeitig laufen lassen: Ein
Steuergerät beantwortet nur eine Anfrage zur Zeit.

| PID | Messwert | Einheit |
|---|---|---|
| 04 | Motorlast (berechnet) | % |
| 05 | Kühlmitteltemperatur | °C |
| 06 | Kurzzeit-Gemischkorrektur, Bank 1 | % |
| 0A | Kraftstoffdruck (Überdruck) | kPa |
| 0B | Saugrohrdruck (absolut) | kPa |
| 0C | Motordrehzahl | 1/min |
| 0D | Geschwindigkeit | km/h |
| 0E | Zündzeitpunkt vor OT | ° |
| 0F | Ansauglufttemperatur | °C |
| 10 | Luftmassenstrom | g/s |
| 11 | Drosselklappe | % |
| 1F | Zeit seit Motorstart | s |
| 21 | Strecke mit Motorkontrollleuchte | km |
| 2C | Abgasrückführung, Sollwert | % |
| 2E | Tankentlüftung, Sollwert | % |
| 2F | Tankfüllstand | % |
| 30 | Warmläufe seit dem Löschen | – |
| 31 | Strecke seit dem Löschen | km |
| 33 | Luftdruck (absolut) | kPa |
| 42 | Spannung am Steuergerät | V |
| 43 | Motorlast (absolut) | % |
| 44 | Luftverhältnis, Sollwert | – |
| 45 | Drosselklappe (relativ) | % |
| 46 | Umgebungstemperatur | °C |
| 47 | Drosselklappe B (absolut) | % |
| 4D | Laufzeit mit Motorkontrollleuchte | min |
| 52 | Ethanolanteil | % |
| 59 | Kraftstoffdruck im Verteilerrohr (absolut) | kPa |
| 5A | Fahrpedal (relativ) | % |
| 5B | Ladezustand der Hybridbatterie | % |
| 5C | Motoröltemperatur | °C |
| 5E | Kraftstoffverbrauch | L/h |
| 61 | Drehmoment, Fahrerwunsch | % |
| 62 | Drehmoment, Istwert | % |
| 63 | Bezugsdrehmoment | N·m |

## Tabellen und Grenzen

- 35 Messwerte mit Formel in `web/src/can/diag-tables/obd-pids.json`, Dienste, Ablehnungsgründe und Fehlerbereiche in
  `dienste.json`; jede Zeile nennt ihre Quelle (Wikipedia, opendbc). Weitere PIDs zeigt die Ansicht nicht.
- Fehlercodes mit Bereich („P0301: Zündung oder Fehlzündungen“), nicht mit dem einzelnen Fehlertext: Eine Liste mit eindeutig
  freier Lizenz wurde nicht gefunden.
- **Momentaufnahme (02):** gleiche PIDs und Formeln wie bei den Live-Daten; PIDs ohne belegte Formel stehen als Rohbytes da.
  Gelesen wird Aufnahme 0 und, wenn es sie nicht gibt, Aufnahme 1, weil die Quellen verschieden zählen. Quellen: Wikipedia (Bedeutung),
  [x-engineer.org](https://x-engineer.org/obd-diagnostic-service-mode-02-request-powertrain-freeze-frame-data/) und
  [Device::ELM327](https://metacpan.org/pod/Device::ELM327) (Aufbau).
- **Überwachung (06):** Aufbau, Namen und Skalierungen aus Device::ELM327 (Artistic License), Tabelle in
  `diag-tables/obd-monitor.json`. Skalierungen, die dort nicht stehen oder sich widersprechen, zeigt die Ansicht als Rohwert
  („roh“), herstellereigene Prüfungen als Nummer. „Außerhalb“ heißt: Wert kleiner als Minimum oder größer als Maximum. Nur an CAN.
  Der Tooltip einer Zeile zeigt die Antwort in hex. Die Tabelle hat nur diese eine Quelle und ist an keinem Fahrzeug geprüft.
- Verläufe der Live-Daten zeigt der Modus Signale ([can-signale.md](can-signale.md)), im Skript geht es mit `Obd` und `Uds`
  ([can-skripte.md](can-skripte.md)).

Block: `dotnet/MatPerfekt.Compiler/Simulation/ObdBlocks.cs`, Tests `dotnet/MatPerfekt.Tests/ObdBlockTests.cs`.
Code: `web/src/can/obd.ts` (Ablauf), `diag-services.ts` (Dienste, Tester), `diag-vehicle.ts` (Vorlagen, Sperren),
`workspaces/obd-view.ts` (Ansicht). Tests: `web/test/obd.test.ts`, e2e `web/test/e2e-obd.mjs`.
