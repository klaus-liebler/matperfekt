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

## Tabellen und Grenzen

- 35 Messwerte mit Formel in `web/src/can/diag-tables/obd-pids.json`, Dienste, Ablehnungsgründe und Fehlerbereiche in
  `dienste.json`; jede Zeile nennt ihre Quelle (Wikipedia, opendbc). Weitere PIDs zeigt die Ansicht nicht.
- Fehlercodes mit Bereich („P0301: Zündung oder Fehlzündungen“), nicht mit dem einzelnen Fehlertext: Eine Liste mit eindeutig
  freier Lizenz wurde nicht gefunden.
- Es fehlen Momentaufnahmen (Dienst 02) und Überwachungswerte (Dienst 06): Der Aufbau war in den freien Quellen nicht belegt.
- Verläufe der Live-Daten zeigt der Modus Signale ([can-signale.md](can-signale.md)), im Skript geht es mit `Obd` und `Uds`
  ([can-skripte.md](can-skripte.md)).

Code: `web/src/can/obd.ts` (Ablauf), `diag-services.ts` (Dienste, Tester), `diag-vehicle.ts` (Vorlagen, Sperren),
`workspaces/obd-view.ts` (Ansicht). Tests: `web/test/obd.test.ts`, e2e `web/test/e2e-obd.mjs`.
