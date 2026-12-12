# CAN: Sendeliste und Signale

Zwei Modi der CAN-Messung: **CAN ▸ Modus ▸ Senden** (roter Reiter ganz rechts) schickt Botschaften von Hand, per Taste oder
zyklisch. **CAN ▸ Modus ▸ Signale** (türkiser Reiter) zeigt Verläufe.

**Bisher nur an virtuellen Kanälen geprüft, nicht an einem echten Bus.**

## Senden

1. Dem Kanal eine DBC zuordnen (Spalte DBC), wenn es eine gibt
2. Reiter Senden ▸ **Neue Zeile**, Botschaft wählen und Signalwerte eintragen. Ohne DBC: Bytes wie bei candump, `123#DEADBEEF`
3. CAN ▸ **Start**, dann **Senden** in der Zeile oder Reiter Senden ▸ **Zyklisch senden**

| Spalte | Bedeutung |
|---|---|
| aktiv, Zyklus | Zeilen mit Haken und einem Zyklus ab 5 ms laufen bei „Zyklisch senden“ mit; 0 heißt nur von Hand |
| Taste | sendet die Zeile bei diesem Zeichen, solange die Ansicht vorne ist und kein Eingabefeld den Fokus hat |
| Zähler | dieses Byte (ab 0) zählt mit jeder Botschaft hoch |
| Zufall | zufällige Datenbytes; eingetragene Signale und der Zähler bleiben |

Nichts geht von selbst hinaus: Auch aktive Zeilen senden erst nach „Zyklisch senden“, und mit der Messung endet es. Kanäle mit
„nur mithören“ oder „Senden gesperrt“ senden nicht. Nach einem Fehler setzt die Zeile aus, bis man neu startet.

Den Takt gibt der Browser, auch im Hintergrund, mit einigen Millisekunden Schwankung. Für harte Zykluszeiten gehört die
Botschaft in ein Modell auf dem Gerät.

Werte werden wie im Skript (`Dbc.Encode`) auf den Bereich des Signals begrenzt und gerundet. Bei einem Multiplexer zeigt die
Zeile nur die Signale der gewählten Seite.

## Signale

Links ankreuzen, rechts stehen Wert, Minimum, Maximum und der Verlauf.

| Quelle | Name |
|---|---|
| DBC | `virtuell0/Motor.Drehzahl` |
| Buslast der letzten Sekunde je Kanal | `virtuell0/Buslast` |
| Live-Daten aus OBD-2 | `OBD/…` |
| Task Controller und Geschwindigkeiten am ISOBUS | `ISOBUS/…` |
| PDOs am CANopen-Netz | `CANopen/32/…` (Node-ID) |

DBC-Signale holt MatPerfekt beim Ankreuzen aus dem Puffer der Messung nach. Werte der anderen Modi erscheinen in der Liste,
sobald der erste gekommen ist.

- **Darstellung**: getrennt untereinander, gemeinsam oder XY (das erste gewählte Signal ist x)
- **Zeitfenster**: die letzten 5 bis 300 s oder alles. Je Signal bleiben 200 000 Werte
- **Messlinie**: Klick ins Diagramm, nochmal darauf entfernt sie
- **Stopp** legt die gewählten Signale als Lauf in den **Daten-Inspektor**: Messungen überlagern, vergleichen, als CSV speichern
- **In den Workspace**: je Signal eine `TimeSeries`, z. B. `Motor_Drehzahl`, für Skripte. Dazu PNG und SVG
- „Leeren“ und ein neuer Start beginnen die Verläufe von vorn

Die Buslast rechnet klassische Botschaften bitgenau mit Stopfbits. Bei CAN FD fehlen die Stopfbits im Datenteil, der Wert
liegt dort etwas zu niedrig. Fehlerbotschaften zählen nicht richtig mit, weil ihre Länge nicht bekannt ist.

## In der Datei

```json
"sendeliste": [
  { "kanal": "virtuell0", "botschaft": "Motor", "signale": { "Drehzahl": 1000, "Gang": 3 }, "zyklusMs": 100, "aktiv": true },
  { "kanal": "virtuell0", "botschaft": "123#0000", "zyklusMs": 0, "aktiv": false, "taste": "a", "zaehlerByte": 1 }
],
"signale": { "liste": ["virtuell0/Motor.Drehzahl", "virtuell0/Buslast"], "fensterS": 20, "darstellung": "getrennt" }
```

## Im Code

- `web/src/can/txlist.ts` (Sendeliste), `can/signals.ts` (Verläufe, Buslast), `hw/dbc-view.ts` (`encodeSignal`)
- `web/src/workspaces/tx-view.ts`, `workspaces/signals-view.ts`
- Tests: `web/test/can-signals.test.ts`, e2e `web/test/e2e-can-signals.mjs`

**Grenzen:** Das Diagramm lässt sich nicht abdocken. Balken, Lampe und Rundinstrument gibt es hier nicht.
