# USB-Leistungsmesser ALIENTEK C2 / C2 Pro

Spannung, Strom, Leistung, Energie und Ladung an einer USB-Verbindung, gemessen mit dem ALIENTEK C2 (USB `2E88:C2C2`)
direkt im Browser über WebUSB. Das Gerät hat seine eigene Firmware, MatPerfekt spielt nichts auf.

> **Am echten C2 in Betrieb** (Klaus, 19.12.2026): Verbindung und Messwerte gehen. Die einzelnen Punkte der
> [Prüfliste](#am-echten-gerät-prüfen) (Genauigkeit, Vorzeichen, CC1/CC2, Abziehen) sind noch nicht bestätigt.

- Code: `web/src/hw/alientek-c2.ts` (Protokoll, Gerät), `web/src/hw/power-meter.ts` (Messung), `web/src/workspaces/power-view.ts` (Ansicht)
- Block: `PowerMeter` in `web/src/engine/library.ts`, `PowerMeterBlock` in `dotnet/MatPerfekt.Compiler/Simulation/Library.cs`
- Tests: `web/test/alientek-c2.test.ts`, `web/test/power-meter-block.test.ts`, `web/test/e2e-power-meter.mjs`, `PowerMeterBlockTests.cs`, `web/test/signal-filter.test.ts`
- Filter und Linien: `web/src/hw/signal-filter.ts`, `web/src/hw/limits.ts`, Ton `web/src/ui/alarm-sound.ts`, Bedienung `web/src/ui/line-board.ts` (gemeinsam mit dem [PPK2](ppk2.md))

## Anschließen

1. Den Rechner an die Buchse **PC-USB In** des C2 stecken. Die ALIENTEK-Software muss geschlossen sein.
2. Chrome oder Edge nehmen (Firefox und Safari können kein WebUSB).
3. **Apps ▸ USB-Leistungsmesser** (oder im Tab „Gerät“ **Hardware ▸ ALIENTEK C2**) und den C2 auswählen. Beim nächsten
   Mal verbindet die App ihn ohne Auswahl.

### Windows: WinUSB-Treiber

WebUSB geht unter Windows nur über den Treiber **WinUSB**. Ob er schon geladen ist, zeigt der Geräte-Manager oder:

```powershell
Get-PnpDevice -PresentOnly | Where-Object InstanceId -match 'VID_2E88' | Format-List FriendlyName, Status, Class, Service, InstanceId
```

Steht bei `Service` `WINUSB`, ist nichts zu tun. Sonst mit [Zadig](https://zadig.akeo.ie/): *Options ▸ List All Devices*,
das Gerät mit der USB-ID `2E88 C2C2` wählen (die ID genau prüfen, Zadig ersetzt den Treiber jedes gewählten Geräts), als
Ziel **WinUSB** einstellen, *Replace Driver*. Danach findet die ALIENTEK-Software das Gerät womöglich nicht mehr. Zurück geht es im
Geräte-Manager: Gerät deinstallieren mit „Treiber entfernen“, dann neu anstecken.

### Linux

Regel in `/etc/udev/rules.d/`, danach neu anstecken:

```text
SUBSYSTEM=="usb", ATTRS{idVendor}=="2e88", ATTRS{idProduct}=="c2c2", MODE="0666", TAG+="uaccess"
```

## Messen

| | |
|---|---|
| Werte | Spannung, Strom, Leistung (U · I, in der App gerechnet), D+, D−, CC1, CC2; 50 Messwerte je Sekunde |
| Energie, Ladung | Trapezregel seit „Neu beginnen“; Lücken über 1 s zählen nicht |
| Aufzeichnung stoppen | zeigt den ganzen Verlauf mit [Statistik](#statistik-nach-dem-stoppen); der C2 misst weiter, Momentanwerte und Block laufen weiter |
| Neu beginnen, Neue Aufzeichnung | alles auf null, die bisherige Aufzeichnung geht verloren |
| Mausrad im Verlauf | dehnt die Zeitachse, mit Umschalt verschiebt es; zurück mit „Mitlaufen“ bzw. „Alles zeigen“ |
| Momentanwerte | Feld mit × schließen, mit dem Häkchen wieder öffnen (bleibt gemerkt) |
| CSV speichern | ins offene Projekt, ohne Projekt als Download; im Skript `var T = Readtable("leistung-….csv");`, dann `T["U_V"]`, `T["I_A"]`, `T["P_W"]` über `T["t_s"]` |
| In den Workspace | Zeitreihen `usb_U`, `usb_I`, `usb_P` |
| Rohdaten | letztes Messpaket Byte für Byte mit den ausgewerteten Stellen, darunter alle Pakete als Hex |

Gespeichert bleiben 500 000 Messwerte (knapp 3 Stunden), darüber fällt das älteste Zehntel weg; Energie und Ladung zählen
weiter. Die Zeit ist die Ankunftszeit im Browser, das Gerät schickt keinen bekannten Zeitstempel.

## Filter

Wirken auf Verläufe, Anzeige von U, I, P, Messlinien und (wenn nicht anders gewählt) Grenzlinien. Energie, Ladung, Block und
Workspace rechnen immer mit den Rohwerten; die CSV enthält die Rohwerte und zusätzlich die gefilterten.

| Filter | Rauschen | Sprung | geeignet für |
|---|---|---|---|
| Rohwerte | bleibt | sofort | Fehlersuche |
| **Sprungfilter** (Vorgabe) | gemittelt | im selben Messwert, senkrecht; kleinere anhaltende nach 5 Messwerten (0,1 s) | Lastwechsel, Zustände |
| Adaptiver Tiefpass | gemittelt | große fast ganz nach ein bis zwei Messwerten, kleine weich | allmähliche Verläufe |
| Median | Ausreißer ganz weg | steil, aber um die halbe Glättungszeit verspätet; kürzere Spitzen fehlen | Störspitzen |
| Mittel mit Min/Max-Band | gemittelt, Band zeigt die Schwankung | Band sofort, Mittel langsam | Überblick, ohne etwas zu verstecken |

Sprungfilter und adaptiver Tiefpass schätzen das Rauschen laufend aus den Abweichungen der letzten 2 s. Als Sprung gilt,
was das 2,5- (fein), 4- (mittel) oder 7-Fache (grob) davon überschreitet. „Rohwerte dahinter“ zeigt, was der Filter weglässt.
Nicht alles, was zappelt, ist Messrauschen: Ein Funkmodul zieht wirklich pulsierenden Strom.

## Linien, Warnung, Alarm

Zeichnen wie in den Scope-Fenstern (Gerade, Waagrechte, Senkrechte, Tangente, Wendepunkt, Rückgängig, Bild speichern) und
**Messen** mit zwei Messlinien und Wertetabelle. Dazu drei Linien für laufende Messungen, in jedem der drei Verläufe beliebig viele:

| Linie | Statistik | Hintergrund | Ton |
|---|---|---|---|
| Grenzlinie | ja | – | – |
| Warnlinie | ja | gelb | tiefer Ton alle 3 s |
| Alarmlinie | ja | rot | Doppelton alle 0,7 s |

Werkzeug wählen und ins Diagramm klicken; ziehen verschiebt, Doppelklick auf die Beschriftung oder die Tabelle setzt den
Wert genau. Über dem Signal gesetzt gilt die Linie als verletzt, wenn es darüber liegt, unter dem Signal, wenn es darunter
liegt (Tabelle: über/unter). Die Statistik zählt seit „Neu beginnen“, auch für später gesetzte Linien: Zeit darüber und
darunter, Zahl der Verletzungen, längste, Extremwert. Nach einer Änderung an Linien oder Filter wird sie aus den
gespeicherten Werten neu gerechnet.

Hintergrundfarbe und Ton gibt es nur während der laufenden Aufzeichnung. Farbe und Meldung bleiben nach einer Verletzung noch 1 s stehen. Geprüft wird bei jedem Messwert, auch wenn ein anderer Tab
der App offen ist; der Ton braucht eine Bedienung der Seite, das Öffnen der Ansicht genügt. **Linien prüfen Rohwerte**
löst auch bei kurzen Spitzen aus, die der Filter entfernt. Grenzlinien und Filter bleiben im Browser gemerkt.
Das ist eine Anzeige, keine Schutzeinrichtung: Sie schaltet nichts ab.

## Statistik nach dem Stoppen

Nach dem Stoppen (auch nach dem Abziehen) zeigt der Verlauf die ganze Aufzeichnung, darunter steht die Zeile **Gesamt**: Mittel,
Minimum und Maximum je Größe, Ladung, Energie. Für einzelne Zeitabschnitte **Statistikbereich** wählen und im Diagramm
aufziehen, beliebig oft. Jeder Bereich bekommt eine eigene Zeile und bei jeder Grenz-, Warn- und Alarmlinie eigene Zeiten,
Verletzungen und Extremwerte. Eine Verletzung, die am Anfang des Bereichs schon läuft, zählt dort mit.

Kanten lassen sich im Diagramm ziehen, Beginn, Ende und Name in der Tabelle ändern. Eine neue Aufzeichnung verwirft die Bereiche.

## Block „USB-Leistungsmesser“

Bibliothek ▸ Hardware: Ausgänge Spannung in V, Strom in A, Leistung in W. In **Echtzeit** liefert er den neuesten
Messwert des verbundenen C2, auch zusammen mit einem Board (z. B. PWM am Board stellen, Leistung am C2 messen). Den C2
**vor** dem Start verbinden: Sonst rechnet der Lauf mit `Testspannung` und `Teststrom` und sagt das in der
Statuszeile. Bleiben die Messwerte im Lauf aus, bricht er mit einer Meldung ab. „Auf Gerät“ geht nicht, der C2 hängt am Rechner.

## Protokoll

ALIENTEK veröffentlicht keines. Quelle sind die USB-Mitschnitte auf
[techtest.org (TTS, Abschnitt 7)](https://techtest.org/tts-meine-eigene-software-fuer-usb-tester-elektronische-lasten-und-netzteile-kostenlos-laeuft-im-browser/),
dort an einem C2 Pro mit Firmware V2.4.4 / V2.5.0 gewonnen. Herstellereigene Klasse 255, Bulk-Endpunkte `0x01` (zum Gerät)
und `0x82` (vom Gerät), je 64 Byte.

```text
EE | Befehl | Länge n | n Datenbytes | Prüfsumme | FF | Nullen bis 63 Byte
```

Prüfsumme = (0x100 − Summe aller Bytes ab `EE`) & 0xFF.

| Befehl | Bytes | Antwort |
|---|---|---|
| Geräteinfo | `EE 01 02 00 00 0F FF` | Kennung, Seriennummer, Name; Aufbau nicht dokumentiert, die App zeigt die lesbaren Texte |
| Messstrom ein | `EE 04 02 01 00 0B FF` | 50 Pakete je Sekunde `EE 04 39` + 57 Datenbytes |

Einen Befehl zum Ausschalten des Messstroms nennt die Quelle nicht; die App gibt beim Trennen nur die Schnittstelle frei.

| Offset ab Datenbyte 0 | im Paket | Wert | Format |
|---|---|---|---|
| 0 – 2 | 3 – 5 | VBUS | uint24 LE, 10 µV |
| 12 – 14 | 15 – 17 | Strom | int24 LE, 10 µA |
| 24 – 25 | 27 – 28 | D+ | uint16 LE, mV |
| 32 – 33 | 35 – 36 | D− | uint16 LE, mV |
| 40 – 41 | 43 – 44 | CC1 | uint16 LE, mV (Zuordnung CC1/CC2 laut Quelle unbestätigt) |
| 48 – 49 | 51 – 52 | CC2 | uint16 LE, mV |

**Absichtlich nicht eingebaut** sind der Scan der Schnellladeprotokolle (`EE 06 …`) und die PD-Abfrage (`EE 05 …`): Dabei
verhandelt der C2 selbst mit dem Netzteil und schaltet dessen Spannung um (je nach Netzteil 9 V, 20 V oder mehr), was ein
angeschlossenes 5-V-Gerät zerstören kann. Der PD-Mitleser (`EE 0C 02 01 00 03 FF`) fehlt ebenfalls noch; seine Pakete
(`EE 0D 3B`) stünden als „unbekannt“ in den Rohdaten.

Pakete mit falscher Prüfsumme, falscher Länge oder unbekanntem Befehl bricht die App nicht ab: Sie zählt sie, meldet jede
Art einmal in der Ausgabe und hält sie in den Rohdaten („nur Befehle und auffällige“).

## Am echten Gerät prüfen

1. Verbindet die App den C2? Wenn nicht: Meldung in der Ausgabe und `Service` aus dem PowerShell-Befehl oben notieren.
2. Stehen rund 50 Werte/s in der Kopfzeile, ohne „ungültige“ oder „unbekannte“ Pakete?
3. Stimmen Spannung und Strom mit der Anzeige des C2 überein, im Leerlauf und mit Last?
4. Last und Quelle vertauschen: Wird der Strom negativ?
5. Passen D+, D−, CC1 und CC2 zur Anzeige des C2? Stecker drehen: Wechselt der Wert zwischen CC1 und CC2, und richtig herum?
6. **Rohdaten** ankreuzen: Steht beim Geräteinfo-Paket die richtige Seriennummer?
7. C2 im Betrieb abziehen und neu verbinden: kommt die Meldung, und geht es danach weiter?

Weicht etwas ab: **Rohdaten speichern** und dazu notieren, was der C2 anzeigte. Alle Offsets stehen in `C2_FIELDS` in
`web/src/hw/alientek-c2.ts`.
