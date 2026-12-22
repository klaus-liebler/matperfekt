# Oszilloskop

Zwei Kanäle mit Trigger und Messwerten, dazu das Spektrum als 3D-Verlauf über der Zeit. Vorbild für die Grenzen ist das
USB-Oszilloskop Hantek 6022BE.

> **Nur nachgebildet:** Die App rechnet ihre Signale selbst, ein Gerät lässt sich noch nicht verbinden. Eingangsbereiche und
> Abtastraten folgen der Beschreibung des 6022BE ([sigrok-Wiki](https://sigrok.org/wiki/Hantek_6022BE)) und sind am Gerät nicht geprüft.

- Code: `web/src/osc/` (`source.ts` Signale und Wandler, `analysis.ts` Trigger, Messwerte, FFT, `oscilloscope.ts` Steuerung), `web/src/workspaces/osc-view.ts` (Ansicht), `web/src/ui/spectrum3d.ts` (three.js, wird erst mit der App geladen)
- Tests: `web/test/oscilloscope.test.ts`, `web/test/e2e-osc.mjs` (`SHOTS=<Ordner> SCALE=2` speichert Bilder)

## Bedienen

**Apps ▸ Oszilloskop ▸ Demo starten.**

| | |
|---|---|
| Mausrad im Zeitbild | Zeit/div, mit Umschalt V/div des Triggerkanals |
| Ziehen | Trigger im Bild verschieben; am linken Rand die Nulllinie, am rechten den Triggerpegel |
| Trigger | Kanal, Flanke, Pegel; Auto, Normal, Einzeln |
| Messwerte | Vss, Mittel, Effektivwert, Frequenz, Tastgrad über den ganzen Block; „übersteuert“, wenn der Wandler am Anschlag ist |
| 3D-Spektrum | Kanal, höchste Frequenz, Verlauf (5–60 s), Dynamik. Mit der Maus drehen und zoomen, oder Schräg, Vorn, Oben |
| In den Workspace | letzter Block als `osz_CH1`, `osz_CH2` |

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

## Offen

- Gerät über WebUSB: eine Klasse mit `ScopeSource` (`source.ts`) und eigener Firmware für den FX2LP; danach Abgleich von Nullpunkt und Verstärkung
- Zeit- und Spannungscursor, Speichern als Datei
