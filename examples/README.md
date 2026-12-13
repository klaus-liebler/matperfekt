# Beispiele

In MatPerfekt **Start ▸ Ordner öffnen** wählen und diesen Ordner (`examples`) öffnen. Ein Doppelklick im Projekt-Explorer öffnet eine Datei.

## Modelle (`modelle/`)

Ein Modell simuliert sofort nach dem Öffnen. Parameter lassen sich rechts ändern, wenn ein Block markiert ist. Ein Doppelklick auf ein Scope öffnet sein Anzeigefenster.

| Datei | Inhalt |
|---|---|
| `pid-regelkreis` | PID-Regler an einer schwingenden Strecke (PT2) |
| `sinus-rauschen-filter` | Verrauschter Sinus, mit PT1 geglättet |
| `digitaler-regler` | Abgetasteter PI-Regler mit Halteglied, Strecke mit Totzeit |
| `zweipunktregler` | Heizung mit Relais und Hysterese |
| `heizung-zustandsautomat` | Dieselbe Aufgabe mit dem Block „Zustandsautomat“ (Stateflow-Teilmenge): Zustände Aus und Ein, Übergänge bei 19 °C und 21 °C, Mindestlaufzeit 5 s über `after(5)`, Zahl der Einschaltungen und aktiver Zustand im Scope. Beschreibung: `docs/zustandsautomat.md` |
| `motor-drehzahl-physik` | Physikalische Modellierung (Simscape-artig): Gleichstrommotor als Bauteil mit gesteuerter Spannungsquelle, elektrischer Masse, mechanischer Referenz und Drehbewegungssensor; PI-Regler für die Drehzahl. Beschreibung: `docs/physik.md` |
| `doppelpendel-3d` | Mehrkörper 3D: Doppelpendel aus zwei Stäben und einer Kugel an Drehgelenken mit leichter Dämpfung; Scope der Gelenkwinkel, XY-Graph der Bahn der Spitze. Doppelklick auf die Welt öffnet die 3D-Ansicht (`docs/physik.md`) |
| `hydraulik-hubwerk` | Hydraulik: Konstantpumpe mit Druckbegrenzungsventil, 4/3-Wegeventil (Hebel als Kennlinie über der Zeit), doppeltwirkender Zylinder hebt 500 kg, hält in Mittelstellung und senkt bis zum Anschlag; Scope mit Weg, Druck und Hebel (`docs/physik.md`) |
| `formula-student-beschleunigung` | Antriebsstrang: Elektromotor (230 N·m, 80 kW) über ein offenes Differential an zwei Reifen (Magic Formula), Rennwagen 280 kg; Beschleunigung 0–100 km/h und 75 m. Scope mit km/h, Weg und elektrischer Leistung (`docs/physik.md`) |
| `traktor-anfahren` | Antriebsstrang: Diesel mit Volllastkurve und P-Drehzahlregler (2000 1/min), Kupplungspedal als Kennlinie, Schaltgetriebe im 2. Gang, Differential, Reifen auf dem Acker, Grubber als Coulomb-Reibung; Scope mit Drehzahl, km/h und Fahrpedal (`docs/physik.md`) |
| `trigger` | Stoppzeit inf mit den Blöcken Trigger Start und Trigger Stop: Der Lauf beginnt mit der steigenden Flanke des Tasters (0,5 s Vorlauf bleiben) und endet 1 s nach der fallenden. Mit einem Taster am Gerät (Digitaler Eingang statt Puls) wie ein Oszilloskop in Echtzeit. |
| `rgb-led` | Drei um 120° versetzte Sinus steuern die RGB-LED eines ESP32-S3 DevKit (Block „On Board RGB LED“, GPIO 48, bei manchen Boards 38): Die Farbe läuft im Kreis. Ohne Board zeigt der Block die Farbe selbst. Mit Board **Echtzeit** oder **Auf Gerät** starten. |
| `tank` | Tank mit Ablauf. Die Blöcke benutzen die Variablen `u0`, `c1` und `c2`: erst `skripte/06-tank-parameter` ausführen |
| `praktikum-pid-pt1` | Modell aus dem Praktikum (Nachbau von `Modell.slx`): PID-Regler in Parallelform K_pr·(1 + 1/(T_n·s) + T_v·s) aus einzelnen Blöcken (Gain, Integrator, Derivative, Summe mit drei Eingängen) an der PT1-Strecke K_ps/(T_s·s + 1), Signale `w` und `x`, ode45 bis 5 s. Parameter aus dem Workspace: erst `skripte/15-praktikum-pid-pt1` ausführen. Abweichungen zu Simulink stehen im Modell |
| `esp32-regelkreis` | Regler im Browser, Strecke am ESP32-S3: PWM an GPIO 2, 10 kΩ zu GPIO 1, dort 10 µF gegen GND. **Hardware ▸ Verbinden**, dann **Echtzeit**. Sollwert mit ↑ und ↓, Kp mit + und − oder am Slider |
| `mega-blink` | Erster Versuch am **Arduino Mega 2560** ohne Verdrahtung: Puls (1 Hz) → Digitaler Ausgang Pin 13, die LED „L“ blinkt. **Hardware ▸ Verbinden**, **Echtzeit**, **Stopp**. Periode 0,2 s: 5 Hz |
| `g431-blink` | Erster Versuch am **WeAct G431 Core** (STM32G431) ohne Verdrahtung: Puls (1 Hz) → Digitaler Ausgang PC6, die blaue LED blinkt. **Hardware ▸ Verbinden**, **Echtzeit**, **Stopp**. Am 8.12.2026 geprüft |
| `g431-analog` | WeAct G431 Core: Analogeingang PA0 (0 … 3,3 V) im Scope, PWM 2 Hz an PA8 mit Schieber für den Tastgrad (↑/↓). Brücke PA8 → PA0 zeigt die Pulse. Abgetastet wird mit 200 Hz: Eine PWM mit 100 Hz oder mehr verletzt das Abtasttheorem, dann über ein RC-Glied (10 kΩ, 10 µF) den Mittelwert messen. Am 8.12.2026 mit dem WeAct G431 geprüft |
| `g431-bme280-wetterstation` | Wetterstation: BME280 an I2C1 (SCL PA15, SDA PB7, 3,3 V, GND) am HSOS MiniG431 oder WeAct G431, Temperatur, Luftdruck und Feuchte als Anzeige und im Scope. **Hardware ▸ Verbinden**, dann **Echtzeit** oder **Auf Gerät** |
| `g431-imu-lage` | Rollwinkel aus einer IMU (MPU6050 an I2C1, wahlweise LSM6DS3): Komplementärfilter aus Blöcken, atan(ay/az) gegen die integrierte Drehrate gx, Zeitkonstante 0,5 s |
| `g431-ds18b20-regelung` | Zweipunktregelung mit einem DS18B20 an PB10 (4,7 kΩ nach 3,3 V; am MiniG431 auf der Platine): Sollwert am Schieber, die LED an PC6 zeigt „heizen“ |
| `g431-vl53l0x-abstand` | Laufzeitsensor VL53L0X an I2C1: Abstand in mm als Anzeige, Balken und Scope |
| `g431-tcs34725-farbe` | Farbsensor TCS34725 an I2C1: Rot-, Grün- und Blauanteil (R/C, G/C, B/C) als Balken |
| `can-netz` | CAN ohne Adapter: Steuerung sendet einen Drehzahlsollwert, der Motor (PT1) antwortet mit Drehzahl, Temperatur und Gang, die Anzeige empfängt; DBC in den Blöcken (`docs/can.md`). Mit CANable in Echtzeit auf dem Bus |
| `fuellstand` | Lehrstrecke Füllstand: Tank als Submodell mit Pumpenkennlinie (Kennlinie), Ablauf nach Torricelli q_ab = A_ab·√(2gh) und begrenztem Integrator 0 ≤ h ≤ 1 m, PI-Regler mit Stellgrößenbegrenzung. Auswertung: `skripte/09-fuellstand-auswertung` |
| `submodell-regelkreis` | Regelkreis mit der Strecke als Submodell, beschriftet mit Text und Rechteck |
| `maske-strecke` | Submodell mit Maske: PT1-Strecke mit den Maskenparametern Verstärkung `K` und Zeitkonstante `T`, der Blocktext zeigt die Werte |
| `eigener-csharp-block` | Regelkreis mit Sättigung und PT2 aus eigenem C#-Code |
| `vektorsignale` | Ein PID-Regler für drei Strecken (PT1, PT2, PTn) auf einmal: Das Signal ist ein Vektor der Breite 3. Der Regelfehler und der Regler rechnen elementweise, der Demux teilt auf die Strecken auf und der Mux fasst die Istwerte wieder zusammen. Breite Leitungen sind dicker gezeichnet, an ihnen steht die Breite. |
| `parameter-als-eingang` | Einstellbare Parameter als Eingang: Die Verstärkung K kommt von einer Hüllkurve (Amplitudenmodulation), die obere Grenze der Sättigung von einer Rampe. Im Eigenschaftenfenster mit ⇥ neben dem Feld herausführen und zurücknehmen |
| `inkrementalgeber` | Inkrementalgeber am ESP32-S3: Spur A an GPIO 4, Spur B an GPIO 5, GND an GND; Signale höchstens 3,3 V (Open-Collector-Geber direkt, die Pull-ups sind an). Ohne Geber zwei Drahtbrücken GPIO 6 → 4 und 7 → 5: Das Modell erzeugt dort ein Quadratursignal, der Zähler steigt um 100 je Sekunde. **Hardware ▸ Verbinden**, dann **Auf Gerät** (in Echtzeit ist das Quadratursignal aus dem Browser zu langsam). Faktor 360/(4·Striche) zeigt Grad |

## Schwebekörper (`schwebekörper/`)

Alles zur Schwebekörper-Strecke an einer Stelle. Die Hardware-Beispiele laufen am **Arduino Mega 2560** mit den Pins und
Umrechnungen von `DFRS_Strecke_26a.slx`: Ventilator-PWM D5 (u in % · 2,55, MatPerfekt · 4095/255), **Relais des Ventilators
D4** (ohne läuft er nicht), Klappen-Servo D9 (φ + Kalibrierung 90°, 544 … 2400 µs), Höhe h an A0 · 0,0674 → cm.
Ohne Board rechnen sie mit dem Testwert der Eingänge. Anschlussplan: `docs/arduino-mega.md`. Test:
`web/test/schwebekoerper-beispiele.test.ts` (Pins, Umrechnungen und Relais wie 26a, Handbetrieb ohne Board, `auswertung` mit
Beispieldaten und mit einer Kennlinien-CSV).

| Datei | Inhalt |
|---|---|
| `handbetrieb` | Nachbau von `DFRS_Strecke_26a`: Ventilator (0 … 100 %, Start 20 %, ↑/↓) und Klappe (0 … 90°, Start 30°, Bild↑/Bild↓, plus „Kalibrierung Klappe“ 90°) mit Schiebern, Schalter Ventilator Ein/Aus (Relais D4, Doppelklick), Höhe h als Zahl und im Scope; **Hardware ▸ Verbinden**, **Echtzeit**, läuft bis Stopp. Stopp schaltet alle Ausgänge aus. Schreibt `u`, `phi`, `h` in den Workspace (`save messung u phi h` für `auswertung`) |
| `kennlinie-luefter` | Kennlinie Ventilator u in % → Höhe h in cm bei Klappe 0°, Relais D4 ein, mit „Kennlinie messen“: Doppelklick auf den Block, **Start**. Stufen 0 … 100 % in 10 % mit Rückweg, intelligenter Modus. Ergebnis als Block, CSV oder Skript (`docs/kennlinie.md`) |
| `kennlinie-klappe` | Kennlinie Klappenwinkel φ → Höhe h bei Ventilator 20 %: 0 … 90° in Schritten von 30° (Schieberbereich in 26a), mit Rückweg |
| `auswertung` (Skript) | Vorlage für die Auswerteplots: Verlauf h mit u und φ, Sprungantwort mit Endwert, 63-%-Linie und Wendetangente (T_E, T_B), Kennlinien mit Streubalken. Lädt `messung.mpws` und die CSV der Kennlinien; fehlt etwas, zeigt sie simulierte Beispieldaten. Stellen zum Anpassen sind mit ►ANPASSEN markiert |
| `praktikum-dfrs-strecke` | Verdichter-Strecke aus dem Praktikum am **Arduino Mega** (Nachbau von `DFRS_Strecke_21b_red.slx`, alles auf einer Ebene): Lüfter-PWM D5, Relais D4, Klappen-Servo D9, Abstand y A0, Drücke p2/p1 A1/A2, Luftmassenstrom A3 (HFM5-Kennlinie); den Tacho wertet das Praktikum nicht aus. Klappe in den Stellungen 0°, 30°, 60° (Bild auf/ab) plus „Kalibrierung Klappe“ (Schieber 0…180°, Start 90° wie in 26a), Relais D4 startet ein (wie 26a), Bereiche Eingabe/Regelstrecke/Ausgabe, Lüfter mit Schieber (Variable Value), Handschalter. Anschlussplan und Umrechnungen: `docs/arduino-mega.md` |
| `schwebekoerper-mega` | Schwebekörperversuch am **Arduino Mega 2560**: PI-Regler im Browser, Lüfter-PWM an D5 (Arduino-Standard 490 Hz, Pins wie DFRS), Relais D4 fest ein, Störklappe (Modellbau-Servo) an D9, Höhensensor an A0 (Höhe in %, nicht in cm wie 26a: der PI-Regler ist darauf eingestellt). Reglerausgang in % (−100 … +100, Anti-Windup), dazu Arbeitspunkt 20 %, dann Verstärkung 4095/100 → PWM, aufgebaut wie `regelkreis` mit dessen Kp 0,2 und Tn 2 s (Klaus, 9.12.2026; vorher Ausgang direkt in PWM 0 … 4095 mit Kp 40, Tn 3,5 s). Board steht auf Arduino Mega. **Hardware ▸ Verbinden**, dann **Echtzeit**; Sollwert mit ↑/↓, Klappe mit Bild↑/Bild↓, „Kalibrierung Klappe“ (Start 90° wie 26a) gleicht die Nullstellung der Mechanik aus. Farbige Bereiche Eingabe, Regler, Regelstrecke, Ausgabe. Anschlussplan: `docs/arduino-mega.md` |
| `regelkreis` | Von Klaus angelegt (9.12.2026): PI-Regelkreis am **Arduino Mega** wie `schwebekoerper-mega` (Ventilator D5 mit Relais D4, Servo D9 mit Kalibrierung 90°, Höhe in % an A0), Sollwert per Handschalter (Doppelklick) zwischen 10 % und 40 % umschaltbar, Start 40 %. Reglerausgang −100 … +100 % (Klaus, 9.12.2026; vorher 0 … 4095), dazu Arbeitspunkt 20 % |
| `schwebekoerper` | Lehrstrecke Schwebekörper: PTn nach Strejc (T_E = 0,8 s, T_B = 3,5 s) und Küpfmüller-Näherung (Totzeit + PT1) als Submodelle im Vergleich, darunter ein PID-Regelkreis nach Chien-Hrones-Reswick. Auswertung: `schwebekoerper-auswertung` |
| `schwebekoerper-auswertung` | Erst `schwebekoerper` öffnen. Misst T_E und T_B über die Wendetangente, vergleicht PTn und Küpfmüller, Kennwerte des Regelkreises |

## Skripte (`skripte/`)

Mit F5 ausführen.

| Datei | Inhalt |
|---|---|
| `01-matrizen` | Gleichungssysteme, Eigenwerte, `Expm` |
| `02-ausgleichspolynom` | `Polyfit` an Messwerten |
| `03-regelungstechnik` | `Margin`, `Step`, `Bode`, `Rlocus` |
| `04-parameterstudie` | Modell im Skript bauen, mehrfach simulieren, Subplots |
| `05-offenes-modell-simulieren` | Das geöffnete Modell aus dem Skript heraus verändern |
| `06-tank-parameter` | Variablen für das Modell `tank` |
| `07-tank-auswertung` | Auswertung des Signals, das `tank` in den Workspace schreibt |
| `09-fuellstand-auswertung` | Erst `fuellstand` öffnen. Anstiegs- und Ausregelzeit, Überschwingen, Arbeitspunkt der Pumpe, linearisierte Strecke |
| `10-sim-parameterstudie` | `Sim("modell", Parameter)`: Modelle aus dem Projekt mehrmals rechnen, mit Blockparametern (`"Regler.Kp"`), Workspace-Variablen und Einstellungen nur für den jeweiligen Lauf |
| `11-linearisieren` | `Linearize`: Tank um verschiedene Arbeitspunkte (gegen die analytische Linearisierung), PID-Regelkreis offen und geschlossen mit Reserven und Vergleich zur Simulation, Schwebekörper mit exakter Totzeit (Küpfmüller) und Padé im Regelkreis |
| `12-pidtune` | `Pidtune`: PI/PIDF für 1/(s+1)³ wie in der MATLAB-Doku, PI für ein PT1 mit Totzeit bei verschiedenen Phasenreserven, Regler für `pid-regelkreis` aus Linearisieren, Entwurf und `Sim(…, r.For("Regler"))` |
| `13-pidtuner` | `PidTuner("Regler")`: interaktiver Reglerentwurf für den PID-Block in `pid-regelkreis` (Modell vorher öffnen), Schieber für Durchtritt und Phasenreserve, „In Block übernehmen“ |
| `14-sisotool` | `SisoTool`: Wurzelortskurve mit ziehbaren Polen und Nullstellen, Vorgaben als Bereiche; dazu `Breakaway` und `Rlocfind` am Lehrbuchbeispiel 1/(s(s+1)(s+2)) |
| `15-praktikum-pid-pt1` | Werte für `praktikum-pid-pt1` (hier die Praktikumswerte eintragen), simuliert und plottet w und x, Gegenprobe mit `Feedback` und `LsimResponse`: ohne D-Anteil gleich, mit idealem Differenzierer nach dem Abklingen der Spitze |
| `16-segelboot-plot` | Segelboot mit Seitenwind nur mit Diagramm-Mitteln: Rumpf als `Patch`, Kurs und Lage über `Hgtransform`/`Makehgtform`, Ruder in einer eigenen Gruppe, Kielwasser als `Animatedline`; `Drawnow` und `Pause` zeigen die Fahrt schon während des Laufs. Erst Steuern, dann Wind, dann Autopilot |
| `17-systemanalysator` | `LinearSystemAnalyzer`: PT2 mit drei Dämpfungen und zeitdiskret in bis zu vier Diagrammen (Sprung, Bode, Pol-Nullstellen, Nyquist), Systeme ein- und ausblenden, Kennwerte und Reserven |

## C#-Blöcke (`bloecke/`)

`saettigung-pt2`: Quelltext der Blöcke aus `eigener-csharp-block`. Nach dem Kompilieren stehen sie in der Bibliothek.

## CANopen (`canopen/`)

| Datei | Inhalt |
|---|---|
| `FactoryControlUnit.eds` | EDS der Factory Control Unit (FCU v3), von der FCU selbst erzeugt (Builder, `CanOpenGenerator`) und aus `factory_in_a_box/firmware_factory_control_unit/generated/` kopiert (Stand FCU-Commit e9cd96d5, Generator universal_register_access 1202585 mit deutschen Namen, 11.12.2026), Node-ID 20h, 500 kbit/s. In einer CAN-Messung unter `canopen.knoten[].eds` eintragen oder **Apps ▸ CANopen ▸ Virtuelle FCU** nehmen (`docs/canopen.md`) |
| `fcu-netz.mpcan.json` | CAN-Messung mit einem virtuellen Kanal und der FCU (aus der EDS oben) als virtuellem Knoten 20h, Heartbeat überwacht. Öffnen, **CAN ▸ Modus ▸ CANopen**, **Start**: Boot-up, dann NMT, SDO lesen/schreiben, PDO-Werte |
| `fcu-echt.mpcan.json` | Dieselbe Messung für die echte FCU: Kanal can0 über einen slcan-Adapter (z. B. WeAct USB2CAN), 500 kbit/s, Knoten 20h nicht virtuell. **Verbinden**, Adapter wählen, **Start** |

## Schaltpläne (`schaltungen/`)

Doppelklick öffnet den Schaltplan, **Schaltplan ▸ Simulieren** rechnet ihn. Mit **Sonde** ein Netz anklicken, dann erscheint seine Spannung im Diagramm. Beschreibung: `docs/schaltung.md`.

| Datei | Inhalt |
|---|---|
| `01-spannungsteiler` | Arbeitspunkt (`.op`): Die Spannungen stehen nach dem Simulieren an den Netzen, V(out) = 8 V |
| `02-rc-tiefpass` | Sprungantwort (`.tran`) und Bode-Diagramm (`.ac`) eines RC-Glieds mit τ = 1 ms, `.meas` misst t63 |
| `03-einweggleichrichter` | Diode mit eigenem `.model`, Glättungskondensator und Last; Sonde auf `in` und `out` |
| `04-emitterschaltung` | NPN-Verstärker mit Basisteiler und Emitterwiderstand, Netznamen `vcc` statt Leitungen, Verstärkung ≈ −2,2 |
| `05-mosfet-schalter` | N-Kanal-MOSFET schaltet eine Last an 12 V, Gate-Puls 0/5 V |
| `06-opv-invertierer` | Idealer Operationsverstärker, Verstärkung −R2/R1 = −10 |
| `07-schwingkreis` | Parallelschwingkreis als Bandpass, `.ac` mit Resonanz bei 5 kHz, `.meas` findet das Maximum |
| `08-diodenkennlinie` | Gleichstrom-Sweep (`.dc`) mit einer Stromquelle: Kennlinie der 1N4148 |
| `09-emitterfolger-ltspice.asc` | LTspice-Schaltplan zum Ausprobieren des Imports: öffnet sich als neuer Schaltplan, die Anschlüsse werden über kurze Leitungsstücke angebunden; Speichern legt eine `.mpsch` an |
| `10-opv-mit-versorgung` | Operationsverstärker mit Versorgungsanschlüssen (Modell `OPV` der Bibliothek) an ±12 V: Verstärkung −10, bei 2 V Eingang begrenzt der Ausgang kurz unter der Versorgung |
| `11-z-diode-led` | Z-Diode `Z5V1` und rote LED `LEDROT` aus der Bibliothek, Gleichstrom-Sweep 0 … 15 V. Doppelklick auf ein Bauteil öffnet Modell und Parameter |
