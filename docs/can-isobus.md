# CAN: Modus ISOBUS (Landtechnik, ISO 11783)

Teilnehmer, Fehler und Einstellungen am ISOBUS mit einem CAN-Adapter: **CAN ▸ Modus ▸ ISOBUS** in einer CAN-Messung.
Bedient wird im violetten Reiter **ISOBUS** ganz rechts. Grundlage ist die Diagnoseschicht ([can-diagnose.md](can-diagnose.md)).

**Bisher nur an der virtuellen Feldspritze geprüft, an keiner echten Maschine.** Die virtuelle Spritze stammt aus derselben
Feder wie Task Controller und Virtual Terminal; eine Gegenprobe am Bus mit fremder Software (z. B. AgIsoStack++) steht noch aus.
Fremde Bedienmasken hat MatPerfekt schon gelesen und gezeichnet: die Beispielmasken von AgIsoStack++.

## Ausprobieren ohne Maschine

1. Start ▸ Neu ▸ CAN-Messung, dann CAN ▸ Modus ▸ ISOBUS
2. Reiter ISOBUS ▸ **Virtuelle Feldspritze**, dann CAN ▸ **Start**
3. Reiter ISOBUS ▸ **Teilnehmen**, die Spritze (80h) anklicken, **Fehler lesen**
4. **TC starten**: Die Spritze meldet sich an, **Einstellen** ändert die Sollmenge
5. Über der Wertetabelle **Auf Automatik**, dann einen der sechs Abschnitte anklicken: Er schaltet nach der Nachfrage um
6. **VT starten**: Die Spritze lädt ihre Bedienmaske hoch. Tasten rechts und Felder der Maske anklicken, z. B. die Sollmenge;
   auf der Seite „Teilbreiten“ löst **Alarm testen** einen Alarm aus

## An der Maschine

Kanal mit echtem Adapter, 250 kbit/s, „nur mithören“ aus. Nur bei stehender Maschine bedienen.

| Befehl | Was passiert |
|---|---|
| Teilnehmen | beansprucht eine eigene Adresse (Wunsch F7h, sonst eine freie), fragt alle nach ihrem NAME und jeden nach Software und Produkt. An echten Adaptern mit Nachfrage |
| Fehler lesen | aktive (DM1) und frühere Fehler (DM2) des gewählten Teilnehmers mit SPN, Fehlerart (FMI) und Anzahl. DM1 kommt auch von selbst jede Sekunde |
| Aktive / Frühere löschen | DM11 / DM3, mit Nachfrage. Danach wird neu gelesen |
| TC starten | MatPerfekt wird Task Controller (Version 3, Dokumentation und Abschnittssteuerung). Anbaugeräte laden ihre Gerätebeschreibung (DDOP) hoch; die Ansicht zeigt Elemente, Prozessdaten und Werte |
| Einstellen | Sollwert an ein Element, nur bei Werten, die das Gerät als einstellbar meldet |
| Auf Automatik / Auf Hand | Abschnittssteuerung des Gestänges: Nur auf Automatik folgt das Gerät dem Task Controller |
| Abschnitt anklicken, Alle an, Alle aus | schaltet Teilbreiten. Grün: an, grau: aus, rot: Fehler; die Kästen sind so breit wie die Abschnitte |
| VT starten | MatPerfekt wird Virtual Terminal (Version 3, 480 × 480 Punkte, Wunschadresse 26h). Geräte laden ihre Bedienmasken hoch und zeigen sie wie am Terminal in der Kabine; je Gerät ein Knopf darüber. Ein Alarm holt sein Gerät nach vorn |

Die Geschwindigkeiten des Traktors (Rad, Boden, gewählt) stehen oben, sobald er sie sendet.

Wer nur zusehen will, nimmt den **Trace** mit Protokoll J1939: Er sendet nichts und geht auch mit „nur mithören“.

## Schutz

- Auf einem Bus darf nur ein Task Controller arbeiten. MatPerfekt horcht vor dem Start bis zu 5 s; ist schon einer da, startet
  es nicht. Taucht später einer auf, schaltet es den eigenen ab.
- Ein Sollwert geht erst nach einer Nachfrage mit Gerät, Element, altem und neuem Wert hinaus. Hat sich das Gerät inzwischen
  neu angemeldet, wird nichts gesendet. Danach liest MatPerfekt den Wert zurück und meldet eine Abweichung.
- Auch ein Virtual Terminal darf es nur einmal geben; dafür gilt dasselbe wie beim Task Controller.
- **Am Virtual Terminal wirkt jeder Druck sofort**, wie in der Kabine. Gefragt wird einmal, beim Start. Was eine Taste auslöst,
  weiß nur das Gerät. Eine gehaltene Taste gilt als losgelassen, sobald die Maske wechselt oder die Ansicht verschwindet.
- Teilbreiten gehen nur auf Automatik und nach einer Nachfrage, die jeden Abschnitt nennt. MatPerfekt schickt dabei den Zustand
  aller Abschnitte, die nicht gewählten unverändert, und wartet, bis das Gerät den neuen Zustand meldet. Bleibt ein Abschnitt
  stehen (etwa, weil der Hauptschalter aus ist), sagt es das.
- An Kanälen mit „nur mithören“ oder „Senden gesperrt“ endet die Teilnahme sofort. Mit der Messung endet sie auch.

## In der Datei

```json
"isobus": { "kanal": "", "adresse": 247, "zyklusMs": 1000 }
```

`kanal` leer heißt: der erste. `adresse` ist die Wunschadresse (0 … 253), `zyklusMs` der Abstand, in dem der Task
Controller die Prozessdaten abfragt (ab 100).

## Im Code

- `web/src/hw/diag/j1939.ts`: Adressvergabe, Anfragen, Transportprotokoll, auch erweitert (ETP)
- `web/src/hw/diag/ddop.ts`: Gerätebeschreibung lesen, prüfen, schreiben
- `web/src/can/isobus.ts` (`IsobusNet`): Teilnehmer, Fehler, Task Controller; `can/isobus-sections.ts`: Teilbreiten;
  `can/isobus-virtual.ts`: virtuelle Feldspritze mit sechs Abschnitten zu 4 m
- `web/src/hw/diag/vt-pool.ts`: Bedienmasken lesen, prüfen, schreiben; `can/isobus-vt.ts` (`VirtualTerminal`): Anmeldung, Befehle
  der Geräte, Bedienung; `ui/vt-draw.ts`: Zeichnung; `workspaces/vt-panel.ts`: Bildschirm; `can/isobus-virtual-mask.ts`: Masken
  der Feldspritze
- `web/src/can/diag-tables/isobus.json`: Namen zu DDI, FMI, Geräteklasse und Funktion
- Tests: `web/test/isobus.test.ts`, `web/test/isobus-vt.test.ts`, e2e `web/test/e2e-isobus.mjs`

**Grenzen:** keine Aufträge (ISOXML). Teilbreiten schaltet der Bediener oder ein Skript, nicht die
Position auf dem Feld (kein GNSS, keine Vorgewende, keine überlappungsfreie Fahrt); gelesen und geschaltet wird über die
gemeinsamen Zustände des Gestänges (DDI 160 bis 176 und 290 bis 305). Prozessdaten
werden abgefragt, nicht abonniert. Gerätebeschreibungen bis 1 MB, sie bleiben nicht gespeichert. Herstellernummern stehen als
Zahl da, SPN ohne Namen.

**Grenzen des Virtual Terminal:** kein Ton, keine Zusatzbedienung (AUX-Joystick), keine Fenstermasken und Tastengruppen, keine
Unterteilnehmer eines Geräts. Frei gezeichnete Grafiken (Graphics Context) und skalierte Grafiken ab Version 4 erscheinen nur als
leerer Rahmen. Maskensätze bis 1 MB; sie bleiben bis zum Schließen der App gespeichert, danach lädt das Gerät sie neu hoch.

**Quellen:** Abläufe und Zahlenwerte nach [AgIsoStack++](https://github.com/Open-Agriculture/AgIsoStack-plus-plus) (MIT),
eigener Code. Das vollständige Datenwörterbuch auf isobus.net ist zwar lesbar, trägt aber einen Urheberrechtshinweis der ISO,
der die Weitergabe ohne Lizenz ausschließt. MatPerfekt enthält deshalb nur eine kleine eigene Tabelle; andere DDIs erscheinen
mit dem Namen aus der Gerätebeschreibung.
