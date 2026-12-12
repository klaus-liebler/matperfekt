# CAN: Diagnoseschicht (ISO-TP, J1939)

Über CAN mit 8 Byte je Botschaft laufen höhere Protokolle: **ISO-TP** (ISO 15765-2) trägt OBD-2 und UDS im Fahrzeug,
**J1939** mit seinem Transportprotokoll trägt Nutzfahrzeuge und ISOBUS. MatPerfekt deutet beide im Trace und bringt
virtuelle Steuergeräte mit. Darauf bauen die Modi OBD-2 ([can-obd.md](can-obd.md)) und ISOBUS ([can-isobus.md](can-isobus.md)) auf.

## Im Trace

Reiter **Trace**, Gruppe **Protokoll** (in der Messung `trace.protokoll`: `ohne`, `isotp`, `j1939`):

| Protokoll | Zusätzliche Spalte | Zusammengesetzte Botschaften (unter dem Trace) |
|---|---|---|
| ISO-TP | Dienst im Klartext (Anfrage, Antwort, Ablehnung mit Grund), bei Teilen langer Botschaften die Art des Rahmens | Antworten über mehrere Rahmen, z. B. die Fahrgestellnummer |
| J1939 | Parametergruppe (PGN), Quelle → Ziel, Anfrage, NAME bei der Adressvergabe | Botschaften über 8 Byte, z. B. DM1 mit mehreren Fehlern |

Das Mithören sendet nie etwas und geht auch an Kanälen mit „nur mithören“. ISO-TP wird nur auf üblichen Diagnosekennungen
gedeutet (11 Bit ab 700h; 29 Bit 18DAxxxxh, 18DBxxxxh, 17Fxxxxxh). Die Liste hält die letzten 500 Botschaften, gezeigt
werden 50.

## Virtuelle Steuergeräte

Reiter **Trace**, Gruppe **Virtuelle Steuergeräte**: ein- und ausschalten am ersten virtuellen Kanal. Sie laufen, solange
die Messung läuft, und nie an einem echten Adapter. In der Datei:

```json
"steuergeraete": [{ "art": "obd", "kanal": "virtuell0" }, { "art": "j1939", "kanal": "virtuell0" }]
```

| Art | Verhalten (alle Werte ausgedacht) |
|---|---|
| `obd` | hört auf 7DFh und 7E0h, antwortet auf 7E8h: Dienst 01 (PID 00, 01, 04, 05, 0C, 0D, 11), 03, 04, 07 und 09 (Fahrgestellnummer); ein gespeicherter Fehler P0301. Dazu UDS am Motor, an einem Komfortsystem (710h/77Ah) und einem Airbag (715h/77Fh), passend zur Vorlage `examples/fahrzeuge/virtuell.diag.json` |
| `j1939` | Feldspritze: beansprucht Adresse 80h, meldet jede Sekunde DM1 mit zwei Fehlern (über das Transportprotokoll), nennt auf Anfrage Software und Produkt, meldet sich an einem Task Controller an ([can-isobus.md](can-isobus.md)) |

Ausprobieren: Virtuelles Fahrzeug einschalten, Protokoll ISO-TP, Start, dann `7DF#02010C5555555555` senden (Drehzahl).

## Im Code

- `web/src/hw/diag/port.ts`: Anschluss an einen Hub-Kanal (`channelPort`) oder als Teilnehmer am virtuellen Bus (`busPort`)
- `web/src/hw/diag/isotp.ts`: `IsoTpLink` (senden und empfangen, Blockgröße, Mindestabstand, Zeitgrenzen), `IsoTpMonitor` (mithören)
- `web/src/hw/diag/j1939.ts`: Kennung, NAME, `J1939Node` (Adressvergabe, Anfragen, BAM und RTS/CTS bis 1785 Byte, erweitert (ETP) bis 1 MB), `J1939Monitor`
- `web/src/can/diag-trace.ts` (Trace), `can/diag-virtual.ts` (virtuelle Steuergeräte)
- Tests: `web/test/diag.test.ts` (verlorene Rahmen, fehlende Flusssteuerung, Überlauf, Adresskonflikt), e2e `web/test/e2e-can.mjs`

**Grenzen:** ISO-TP nur mit normaler Adressierung und klassischem CAN; Mindestabstände unter 1 ms werden zu 1 ms. Das
erweiterte Transportprotokoll (ETP) nimmt höchstens 1 MB an, erlaubt wären 117 MB.

**Quellen:** ISO-TP nach der öffentlichen Beschreibung (Wikipedia, ISO 15765-2); PGN-Nummern, Zeitgrenzen, NAME-Felder und
Adressvergabe nach [AgIsoStack++](https://github.com/Open-Agriculture/AgIsoStack-plus-plus) (MIT), Motor-PGNs nach der
J1939-Einführung von csselectronics.com. PGNs ohne solchen Beleg zeigt der Trace nur als Nummer.
