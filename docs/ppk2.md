# Nordic Power Profiler Kit II (PPK2)

Strom mit 100 000 Messwerten je Sekunde und in jedem Messwert der Zustand von acht Digitaleingängen. Ereignisse des
Prüflings liegen damit ohne Abgleich auf derselben Zeitachse wie der Strom (Raster 10 µs). Gedacht für Schaltungen bis
5 V und 1 A; für USB-Netzteile, Schnellladen und größere Ströme ist der [ALIENTEK C2](alientek-c2.md) da.

> **HW-Test ausstehend.** Alles ist gegen ein nachgebildetes Gerät geprüft, noch nicht gegen ein echtes PPK2.
> Prüfliste: [unten](#am-echten-gerät-prüfen).

- Code: `web/src/hw/ppk2.ts` (Protokoll, Dekoder, Gerät), `power-recording.ts` (Aufzeichnung, Ereignisse), `power-profiler.ts` (Steuerung), `web/src/workspaces/ppk2-view.ts` (Ansicht), `web/src/ui/line-board.ts` (Filter- und Linienbedienung, gemeinsam mit dem C2)
- Tests: `web/test/ppk2.test.ts`, `web/test/e2e-ppk2.mjs`

## Anschließen

1. Chrome oder Edge nehmen (Web Serial). Der Power Profiler von Nordic muss geschlossen sein. Ein Treiber ist unter Windows 10/11 voraussichtlich nicht nötig, die serielle Schnittstelle bringt Windows mit.
2. **Apps ▸ Power Profiler (PPK2)** und das PPK2 auswählen. Stehen zwei Einträge da und der erste antwortet nicht, den anderen nehmen.
3. Prüfling anschließen:

| Betriebsart | Anschluss | Spannung in der App |
|---|---|---|
| Quelle | Prüfling an VOUT und GND, keine andere Versorgung | stellt das PPK2 ein, 0,8 … 5 V |
| Amperemeter | fremde Versorgung an VIN, Prüfling an VOUT, Masse gemeinsam | nur für die Rechnung, das PPK2 misst sie nicht |

4. Marken: GPIOs des Prüflings an D0 … D7 des Logikanschlusses, dazu dessen VCC an die Versorgung des Prüflings (laut Nordic 1,6 … 5,5 V) und GND an Masse.

Über 500 mA braucht das PPK2 beide USB-Kabel.

**Sicherheit:** Nach dem Verbinden ist der Ausgang immer aus. Spannung und Betriebsart lassen sich nur bei ausgeschaltetem
Ausgang und ohne Messung ändern, über 3,6 V fragt „Ausgang ein“ nach. „PPK2 trennen“ und „Schließen“ schalten den Ausgang
aus. Beim Neuladen der Seite oder Abziehen des USB-Kabels im Betrieb geht das nicht: Dann kann der Ausgang an bleiben,
solange das PPK2 versorgt ist. Neu verbinden schaltet ihn aus.

## Messen

1. Spannung einstellen, **Messen**, dann **Ausgang ein**: So ist der Einschaltvorgang mit drauf.
2. Im Prüfling zu Beginn eines Ereignisses den GPIO setzen, am Ende zurücknehmen.

| | |
|---|---|
| Verlauf | Ziehen wählt einen Ausschnitt, Mausrad dehnt die Zeitachse, mit Umschalt verschiebt es; **Mitlaufen** zurück zur laufenden Messung |
| Kennzahlen | Mittel, Minimum, Maximum, Ladung und Energie der Auswahl, ohne Auswahl des Bildes |
| Ereignisse | je Eingang und Pegel: Anzahl, Dauer, Energie und Ladung je Ereignis, mittlerer Strom, Spitze, Anteil an der gesamten Ladung. Klick färbt die Abschnitte im Verlauf und listet die letzten 100, Klick darauf zeigt den Abschnitt |
| Strom als CSV | Auswahl oder Bild, höchstens 500 000 Zeilen, sonst gemittelt: `t_s;I_A;D0…D7` |
| Ereignisse als CSV | alle gemerkten Abschnitte mit Beginn, Dauer, Ladung, Energie |
| In den Workspace | `ppk_I`, `ppk_P`, `ppk_D0` … für Skripte, höchstens 100 000 Werte |

Energie = Ladung · eingestellte Spannung; der Spannungsabfall im PPK2 ist nicht berücksichtigt. Ein Abschnitt vor der
ersten und nach der letzten Flanke zählt nicht als Ereignis. Einzelwerte bleiben 5 Minuten, davor Mittel, Minimum und
Maximum je 10 ms; Summen und Ereignisstatistik laufen über die ganze Messung (höchstens 12 Stunden). Einzeln gemerkt
werden die letzten 20 000 Abschnitte je Eingang.

Beim Umschalten des Messbereichs entstehen kurze Spitzen. Die App ersetzt dort drei Messwerte (30 µs) durch ein
gleitendes Mittel: Flanken sind verschliffen, und ein kurzer Rest eines Ereignisses kann in den nächsten Abschnitt
fallen. Für Ereignisse unter etwa 0,1 ms sind die Zahlen darum nur Anhaltswerte.

## Filter, Linien, Warnung, Alarm

Bedienung, Filter und Statistik wie beim [ALIENTEK C2](alientek-c2.md#filter). Unterschiede:

| | PPK2 |
|---|---|
| Vorgabe | **Rohwerte**: Der Verlauf zeigt als Hüllkurve jede Spitze, und die Linien prüfen jeden der 100 000 Messwerte/s. Ein Alarm kommt auch bei einer Spitze von 10 µs, die Zeit darüber ist auf 10 µs genau |
| Mit Filter | rechnet mit Mittelwerten je 1 ms, Glättungszeit 5 ms … 1 s. Kürzere Spitzen zeigt nur das Min/Max-Band; **Linien prüfen Rohwerte** löst trotzdem bei ihnen aus |
| Ausschnitt unter 0,2 s | zeigt immer Einzelwerte, auch mit Filter |
| Einheit | Verlauf und Linien in mA (10 µA: 0,01) |
| Messen | zwei Messlinien mit Strom, Differenz, Minimum, Maximum, Mittel, Ladung und Energie dazwischen, immer aus Rohwerten |
| Statistik | über die ganze Aufzeichnung. Wo es keine Einzelwerte mehr gibt (älter als 5 Minuten), schätzt die App nach einer Änderung an Linien oder Filter und in Statistikbereichen aus 10-ms-Abschnitten; die Ansicht sagt es dazu |
| Statistikbereich | wie beim [C2](alientek-c2.md#statistik-nach-dem-stoppen), nach „Messung stoppen“. Ist schon ein Ausschnitt ausgewählt, wird er sofort zum Bereich |

Kennzahlen, Ereignisse, CSV und Workspace bleiben Rohwerte. Einstellungen und Linien sind getrennt vom C2 gemerkt.

## Protokoll

Nordic veröffentlicht keines. Quellen: [ppk2-api-python](https://github.com/IRNAS/ppk2-api-python) (GPL-2.0, nur als
Beschreibung benutzt, kein Code übernommen) und das
[Handbuch](https://docs.nordicsemi.com/r/bundle/ug_ppk2/page/ug/ppk/ppk_user_guide_intro.html). USB-Kennung `1915:c00a` aus Nutzerberichten im Nordic-Forum.

| Befehl | Bytes |
|---|---|
| Messen, Anhalten | `06`, `07` |
| Ausgang ein, aus | `0C 01`, `0C 00` |
| Spannung | `0D` + mV, höherwertiges Byte zuerst (3300 mV: `0D 0C E4`) |
| Amperemeter, Quelle | `11 01`, `11 02` |
| Kalibrierung lesen | `19`, Antwort Textzeilen `R0: …` bis `END` |

Messwert, 4 Byte, Little Endian:

| Bit | Inhalt |
|---|---|
| 0 – 13 | ADC |
| 14 – 16 | Messbereich 0 … 4 |
| 18 – 23 | laufende Nummer (**steht nicht in der Quelle, Annahme**) |
| 24 – 31 | D0 … D7 |

An der laufenden Nummer erkennt die App verlorene Messwerte und füllt sie mit dem letzten Wert auf („Werte aufgefüllt“).
Zählt sie am echten Gerät nicht, misst die App trotzdem und zeigt „Lücken nicht erkennbar“.

```text
x = (4 · ADC − O) · 1,8 V / 163840 / R
I = UG · (x · (GS · x + GI) + S · U + I₀)      O, R, GS, GI, S, I₀, UG je Messbereich aus der Kalibrierung
```

## Am echten Gerät prüfen

1. Verbindet die App das PPK2 (welcher Eintrag bei zweien)? Ausgang danach aus?
2. Ohne Prüfling 1,8 V, 3,3 V und 5 V einstellen und **mit dem Multimeter an VOUT nachmessen**, erst dann etwas anschließen.
3. Stehen rund 100 000 Werte/s da, ohne „aufgefüllt“ und ohne „Lücken nicht erkennbar“?
4. Bekannter Widerstand an VOUT, z. B. 1 kΩ bei 3,3 V: 3,3 mA? Auch mit 100 kΩ (33 µA) vergleichen.
5. D0 mit bekanntem Takt ansteuern: stimmen Dauer und Anzahl, steht es beim richtigen Eingang?
6. Messung 10 Minuten laufen lassen: Passt die angezeigte Zeit zur Uhr?
7. Im Betrieb abziehen und neu verbinden: kommt die Meldung, ist der Ausgang danach aus?
8. Alarmlinie knapp über den Ruhestrom setzen, Last zuschalten: rot und Ton? Bleibt die Rate dabei bei 100 000 Werten/s?
