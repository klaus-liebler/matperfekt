# Oszilloskop

Zwei Kanäle mit Trigger, Messwerten und Messlinien, dazu das Spektrum als 3D-Verlauf über der Zeit. Gerät: USB-Oszilloskop
Hantek 6022BE über WebUSB. Ohne Gerät gibt es nachgebildete Signale (**Demo**).

> **Am echten Gerät geprüft** (protzklotz, 30.12.2026, `04B4:6022`, Chromium): Verbinden, 1 kHz an CH1, 1 µs/div bis 100 ms/div, bis 24 MS/s.
> **Noch offen:** Signal an CH2, Abgleich, schnelle Signale, Abziehen im Betrieb, siehe [Prüfliste](#am-echten-gerät-prüfen).

- Code: `web/src/osc/` (`source.ts` Signale und Wandler, `hantek.ts` Gerät und Abgleich, `files.ts` CSV, `analysis.ts` Trigger, Messwerte, FFT, `oscilloscope.ts` Steuerung), `web/src/workspaces/osc-view.ts` (Ansicht), `web/src/ui/spectrum3d.ts` (three.js, wird erst mit der App geladen)
- Firmware: gemeinsam mit dem Logikanalysator in `web/src/logic/fx2.ts`
- Tests: `web/test/oscilloscope.test.ts`, `web/test/hantek.test.ts` (führt den Startcode der Firmware in einem kleinen 8051-Interpreter aus), `web/test/e2e-osc.mjs` (`SHOTS=<Ordner> SCALE=2` speichert Bilder)

## Anschließen

1. Chrome oder Edge nehmen (WebUSB). Hantek-Software und OpenHantek schließen.
2. Windows: WinUSB als Treiber. Mit dem Treiber von OpenHantek ist nichts zu tun, er trägt WinUSB schon ein. Sonst einmalig mit [Zadig](https://zadig.akeo.ie/): *Options ▸ List All Devices*, das Gerät mit der
   USB-ID `04B4 6022` (oder `04B5 6022`) wählen, als Ziel **WinUSB**, *Replace Driver*. Die ID genau prüfen: Zadig ersetzt den Treiber jedes
   gewählten Geräts. Die Hantek-Software findet das Gerät danach womöglich nicht mehr; zurück geht es im Geräte-Manager.
   Linux braucht eine udev-Regel. Einen eigenen Treiberhelfer wie beim Logikanalysator gibt es nicht.
3. Direkt am Rechner anstecken, nicht am Hub.
4. **Apps ▸ Oszilloskop ▸ Verbinden**, Gerät auswählen.

**Vorsicht:** Die Masse der Tastköpfe ist mit der Masse des Rechners verbunden. Nicht an Netzspannung und nicht an Schaltungen, deren
Bezugspunkt nicht auf Masse liegen darf. Größter Messbereich ist ±5 V an der Buchse, mit Tastkopf 10:1 ±50 V.
Das Gerät koppelt nur DC; die Bandbreite ist mit 20 MHz angegeben.

## Abgleichen

**Abgleich** öffnet die Zeile dazu. Beide Tastköpfe stehen auf 1:1.

1. Beide Tastköpfe an ihre Masseklemme klemmen, **Nullpunkt messen**. Das gilt für beide Kanäle und alle Bereiche.
2. Eine Gleichspannung anlegen, mit dem Multimeter messen, den Wert eintragen, Kanal wählen, **Verstärkung messen**. Nacheinander etwa 0,4, 0,8,
   2 und 4 V decken alle vier Bereiche ab; jede Spannung gilt für die Bereiche, die sie zu 40 bis 95 % aussteuert. Je Kanal wiederholen.

Unruhige Signale, falsch angeschlossene Kanäle und Abweichungen über 20 % werden abgelehnt. Die Werte liegen im Browser (`mp.osc.hantek`), nicht im
Gerät, und gelten für alle Geräte an diesem Browser: nach einem Gerätewechsel neu abgleichen. **Zurücksetzen** löscht sie.

## Bedienen

**Apps ▸ Oszilloskop**, dann **Verbinden** oder **Demo starten**.

| | |
|---|---|
| Mausrad im Zeitbild | Zeit/div, mit Umschalt V/div des Triggerkanals |
| Ziehen | Trigger im Bild verschieben; am linken Rand die Nulllinie, am rechten den Triggerpegel |
| Trigger | Kanal, Flanke, Pegel; Auto, Normal, Einzeln |
| Messwerte | Vss, Mittel, Effektivwert, Frequenz, Tastgrad über den ganzen Block; „übersteuert“, wenn der Wandler am Anschlag ist. Feste Stellenzahl, Komma immer an derselben Stelle; die Einheit wechselt ab 1000 nach oben und erst unter 0,8 zurück (`readout.ts`) |
| Cursor | Zeit (A, B), Spannung (1, 2) oder beide; im Bild ziehen. Abgelesen werden Δt, 1/Δt, die Spannung beider Kanäle bei A und B sowie ΔU am gewählten Kanal |
| 3D-Spektrum | Kanal, höchste Frequenz, Verlauf (5–60 s), Dynamik. Mit der Maus drehen und zoomen, oder Schräg, Vorn, Oben |
| Speichern | CSV: ganzer letzter Block mit `t_s;CH1_V;CH2_V`, Punkt als Dezimalzeichen, t = 0 am Trigger; PNG: Zeitbild; Workspace: `osz_CH1`, `osz_CH2` |

## Nachgebildete Signale

| Signal | Zu sehen |
|---|---|
| Motorhochlauf mit Resonanz | 40 → 400 Hz Drehfrequenz: Die Ordnungen 1, 2, 3, 4, 6 fächern auf und wachsen, wo sie die Eigenfrequenz 900 Hz kreuzen; 1,7 kHz bleibt fest |
| PWM mit wanderndem Tastgrad | Nullstellen wandern durch die Oberschwingungen |
| Frequenzmodulation | Träger und Oberschwingungen schlängeln sich |
| Rechteck 1 kHz mit RC-Glied | ungerade Oberschwingungen |

Jedes Signal läuft durch 8 Bit, die Eingangsbereiche ±0,5/1/2,5/5 V, etwas Rauschen und höchstens 24 MS/s (zwei Kanäle: 12 MS/s).

## Spektrum

Hann-Fenster, höchstens 32 768 Werte, Pegel in dBV (Effektivwert), ohne Gleichanteil. Zeitbild und Spektrum sind getrennte Blöcke,
damit Zeit/div und Frequenzbereich unabhängig sind. Einen Tiefpass vor dem Abtasten gibt es nicht: Anteile über der halben
Abtastrate erscheinen gespiegelt.

## Gerät und Firmware

Der Browser schreibt die Firmware ins RAM des FX2LP. **Der EEPROM bleibt unberührt**; nach dem Abziehen ist das Gerät wie vorher. Der Code ist
eigener: nach dem „EZ-USB Technical Reference Manual“ (Infineon 001-13670). Belegung und Bereiche stammen aus dem
[sigrok-Wiki](https://sigrok.org/wiki/Hantek_6022BE) und der Dokumentation von
[Hantek6022API](https://github.com/Ho-Ro/Hantek6022API) (GPL, nur als Beschreibung benutzt, kein Code übernommen).

| Anschluss des FX2LP | Aufgabe |
|---|---|
| Port B, Port D | Wandler AD9288: CH1, CH2, 8 Bit mit Versatz 0x80 |
| CTL2 | Takt des Wandlers |
| PC2–PC4, PC5–PC7 | Verstärkung CH1, CH2: 4, 8, 20, 40 mV je Stufe |
| PC0, PC1 | Leuchtdiode |
| PA7 | Rechteck 1 kHz am Ausgang für den Tastkopfabgleich |

- Höchstens 24 MS/s mit einem Kanal, 12 MS/s mit beiden. Der Wandler braucht mindestens 1 MS/s; kleinere Raten entstehen durch Mitteln.
- Bei langsamer Zeitablenkung läuft die Aufnahme durch, sonst wird jedes Bild einzeln aufgenommen.
- Jede Einzelaufnahme ist eine einzige USB-Übertragung. Zwischen zwei Übertragungen lief der Puffer des Geräts (2 KB) ab 12 MB/s über.
- Die ersten 2048 Byte jeder Aufnahme werden verworfen: Es sind Pakete der vorigen, die das Zurücksetzen des FIFO überleben.
- Eine Lücke in der Übertragung wird erkannt und die Aufnahme bis zu dreimal neu angesetzt, nie stillschweigend zusammengesetzt.

## Am echten Gerät prüfen

Erledigt am 30.12.2026 mit 1 kHz an CH1 und offenem CH2: Frequenz 1000 Hz, Tastgrad 50 %, etwa 2 V; alle vier Bereiche liefern
passende Werte; rund 20 bis 25 Bilder/s bei jeder geprüften Zeitablenkung; 90 s ohne Meldung und ohne Ausreißer auf CH2 (4072 Blöcke).

1. Signal nur an CH2: Erscheint es am richtigen Kanal, in allen vier Bereichen?
2. Leuchtdiode grün? 1 kHz am Ausgang für den Tastkopfabgleich?
3. Nullpunkt und Verstärkung abgleichen. Vorher die Werte ansehen: Faktoren weit weg von 1 heißen, dass die Belegung der Verstärkung nicht stimmt.
4. 24 MS/s mit CH1 und ein bekanntes Signal ab 1 MHz: saubere Kurve ohne Sprünge? Der genaue Abtastzeitpunkt gegenüber dem Wandlertakt ist aus dem Handbuch nicht sicher ablesbar.
5. Kabel im Betrieb ziehen und neu verbinden.
