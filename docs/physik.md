# Physikalische Modellierung (Simscape-artig)

Netze aus Bauteilen statt Signalflusspläne. Die Bauteile werden mit ihren Anschlüssen verbunden und nicht
mit Signalen, wie bei Simscape. Der Kern stellt die Gleichungen selbst auf: An jedem Knoten summieren sich die Flüsse zu null.
Bisher gibt es Elektrik, Mechanik rotatorisch und translatorisch sowie die Wandler zwischen den Domänen. Mehrkörper,
Hydraulik und Antriebsstrang folgen (Roadmap, Phase 8).

- Code: `dotnet/MatPerfekt.Compiler/Simulation/Physical.cs` (Netz, Löser), `PhysicalLibrary.cs` (Bauteile)
- Tests: `PhysicalTests.cs` (gegen analytische Lösungen und gleiche Systeme aus kausalen Blöcken), `web/test/physical.test.ts`
- Bibliothek: „Physik: Elektrik“, „Physik: Mechanik rotatorisch“, „Physik: Mechanik translatorisch“, „Physik: Wandler“

Die Beispiele hier laufen als Test (`npm run test:docs`).

## Anschlüsse und Verbindungen

| Domäne | Potentialgröße (über) | Flussgröße (durch) | Farbe |
|---|---|---|---|
| Elektrik | Spannung in V | Strom in A | blau |
| Mechanik rotatorisch | Winkelgeschwindigkeit in rad/s | Moment in N·m | grün |
| Mechanik translatorisch | Geschwindigkeit in m/s | Kraft in N | braun |

- Physikalische Anschlüsse sind kleine Quadrate. Links liegen sie hinter den Signaleingängen, rechts hinter den
  Signalausgängen. Verbindungen haben keine Richtung (kein Pfeil). An einem Anschluss dürfen beliebig viele Leitungen hängen.
- Eine Leitung führt vom rechten Anschluss eines Blocks zum linken eines anderen. Zwei Anschlüsse auf derselben Seite
  verbindet der Editor über eine schon vorhandene Leitung. Gibt es keine, kommt ein **Verbindungspunkt** dazwischen
  („Physik: Wandler“; sein linker und rechter Anschluss sind derselbe Knoten).
- Jedes elektrische Netz braucht eine **Elektrische Masse**. Massen und Trägheiten beziehen sich von selbst auf die
  Referenz. Federn, Dämpfer und Quellen brauchen eine **Mechanische Referenz**, wo sie festgehalten werden.
- Zweipole: v = links − rechts, der Fluss geht links hinein. **Quellen haben Plus rechts**: Mit der Referenz links treiben
  sie das Netz rechts von ihnen. **Sensoren** messen rechts gegen links bzw. den Fluss von links nach rechts.
- Signal und physikalische Größe verbinden nur Wandler wie bei Simscape (PS-Simulink Converter): **gesteuerte Quellen**
  (Signal → Netz) und **Sensoren** (Netz → Signal). Eine Signalleitung an einem physikalischen Anschluss ist ein Fehler.

| Simscape | MatPerfekt |
|---|---|
| Resistor, Capacitor, Inductor, DC Voltage/Current Source, Controlled Voltage/Current Source, Electrical Reference | Widerstand, Kondensator (v0), Spule (i0), Gleichspannungs-/Gleichstromquelle, gesteuerte Quellen, Elektrische Masse |
| Voltage Sensor, Current Sensor, Diode (piecewise linear), Switch | Spannungssensor, Stromsensor, Diode (Vf, Ron, Goff), Schalter (gesteuert, Schwelle) |
| Inertia, Rotational Spring/Damper/Friction, Ideal Torque/Angular Velocity Source, Ideal Rotational Motion Sensor, Ideal Torque Sensor, Simple Gear | Trägheit, Drehfeder, Drehdämpfer, Reibung (Coulomb mit tanh geglättet, viskos), Momenten-/Drehzahlquelle, Drehbewegungssensor (ω, φ), Momentensensor, Getriebe |
| Mass, Translational Spring/Damper/Friction, Ideal Force/Velocity Source, Ideal Translational Motion Sensor, Ideal Force Sensor | Masse, Feder, Dämpfer, Reibung, Kraft-/Geschwindigkeitsquelle, Bewegungssensor (v, x), Kraftsensor |
| DC Motor, Wheel and Axle | Gleichstrommotor (R, L, k, J, b; Anschlüsse +, −, Welle, Gehäuse), Rad an Achse |
| Solver Configuration | entfällt: Das Netz rechnet mit der Schrittweite des Modells |

## Wie gerechnet wird

Vor dem Lauf fasst der Kern jedes zusammenhängende Netz zu einem Block zusammen. Seine Eingänge sind die gesteuerten
Quellen, seine Ausgänge die Sensoren. Je Hauptschritt löst dieser Block die Gleichungen des Netzes (eine DAE). Er nimmt
dafür BDF2, im ersten Schritt Euler rückwärts, und das Newton-Verfahren. Das ist implizit und darum auch bei steifen Netzen stabil.

- Anfangswerte (Spannung am Kondensator, Geschwindigkeit einer Masse …) gelten unmittelbar vor t = 0. Widersprechen sie
  sich, etwa bei zwei starr verbundenen Massen mit verschiedener Geschwindigkeit, gleicht ein sehr kurzer Schritt sie aus.
  Dabei bleiben Impuls und Ladung erhalten.
- In einem Regelkreis über das Netz (Sensor → Regler → gesteuerte Quelle) rechnet das Netz mit den Eingängen des
  vorigen Schritts, sonst gäbe es eine algebraische Schleife. Das ist eine Verzögerung um eine Schrittweite wie bei einem
  Abtastregler. Hängt ein Sensor sofort von der Quelle ab (Spannungsteiler), bleibt es eine algebraische Schleife.
- Genauigkeit: zweiter Ordnung in der Schrittweite. An Sprüngen der Eingänge sinkt sie auf die erste Ordnung. Die Schrittweite des
  Modells muss also zu den schnellsten Vorgängen im Netz passen (etwa ein Zehntel der kleinsten Zeitkonstante).
- Noch nicht: Parameter während des Laufs verstellen (Tune), Signalwerte der Sensoren im Diagramm beim schrittweisen
  Rechnen, Lauf auf dem Gerät.

## RC-Glied

```csharp test
// 10 V über 1 kΩ an 1 mF: τ = 1 s
var m = new Model(5, 0.01);
var q = m.Add("VoltageSourceDC", new { U = 10 }, "Quelle");
var r = m.Add("Resistor", new { R = 1000 }, "R");
var c = m.Add("Capacitor", new { C = 1e-3 }, "C");
var gnd = m.Add("ElectricalReference", null, "Masse");
var kn = m.Add("PhysicalNode", null, "Fuss");
var v = m.Add("VoltageSensor", null, "Messung");
var y = m.Add("SubOut", null, "uC");
m.Connect(q, r).Connect(r, c).Connect(c, kn)          // Quelle (Plus rechts) → R → C → Fußpunkt
 .Connect(kn, gnd).Connect(kn, q).Connect(kn, v)       // Fußpunkt an Masse, Quelle links und Sensor links
 .Connect(v.Out(1), c)                                 // Sensor rechts an den oberen Knoten
 .Connect(v, y);
var res = Sim(m);
var u = res.Out["uC"];
Print($"uC(1 s) = {u.Y[100]:F3} V (10·(1 − e⁻¹) = {10 * (1 - Math.Exp(-1)):F3})");
Print($"uC(5 s) = {u.Y[^1]:F3} V");
Plot(u.T, u.Y, "u_C");
```

```text
uC(1 s) = 6.321 V (10·(1 − e⁻¹) = 6.321)
uC(5 s) = 9.933 V
```

## Drehzahlregelung eines Gleichstrommotors

Ein PI-Regler stellt die Spannung des Motors über eine gesteuerte Spannungsquelle. Der Drehbewegungssensor liefert die
Drehzahl zurück.

```csharp test
var m = new Model(1, 0.0005);
var w = m.Add("Step", new { Zeit = 0.1, Endwert = 100 }, "Sollwert");
var e = m.Add("Sum", null, "e");
var pi = m.Add("PID", new { Kp = 0.5, Ki = 20, D_aktiv = 0 }, "Regler");
var q = m.Add("ControlledVoltageSource", null, "Spannung");
var mot = m.Add("DCMotor", new { R = 2, L = 0.01, k = 0.1, J = 1e-3, b = 1e-4 }, "Motor");
var gnd = m.Add("ElectricalReference", null, "Masse");
var rot = m.Add("RotationalReference", null, "Gehäuse");
var minus = m.Add("PhysicalNode", null, "Minus");
var welle = m.Add("PhysicalNode", null, "Welle");
var s = m.Add("RotationalMotionSensor", null, "Drehzahl");
var y = m.Add("SubOut", null, "omega");
m.Connect(w, e).Connect(e, pi).Connect(pi, q)
 .Connect(q.Out(0), mot)                                         // Plus der Quelle an + des Motors
 .Connect(minus, mot.In(1)).Connect(minus, q.In(1)).Connect(minus, gnd)
 .Connect(mot.Out(1), rot).Connect(mot.Out(1), s)               // Gehäuse an die Referenz, Sensor links daran
 .Connect(mot.Out(0), welle).Connect(s.Out(2), welle)            // Welle an Sensor rechts
 .Connect(s.Out(0), e.In(1)).Connect(s.Out(0), y);
var om = Sim(m).Out["omega"];
Print($"ω(0,3 s) = {om.Y[600]:F1} rad/s, ω(1 s) = {om.Y[^1]:F2} rad/s, höchstens {om.Y.Max():F1} rad/s");
Plot(om.T, om.Y, "ω in rad/s");
```

```text
ω(0,3 s) = 92.7 rad/s, ω(1 s) = 100.00 rad/s, höchstens 136.8 rad/s
```
