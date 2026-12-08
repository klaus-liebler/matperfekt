# Physikalische Modellierung (Simscape-artig)

Netze aus Bauteilen statt Signalflusspläne. Die Bauteile werden mit ihren Anschlüssen verbunden und nicht
mit Signalen, wie bei Simscape. Der Kern stellt die Gleichungen selbst auf: An jedem Knoten summieren sich die Flüsse zu null.
Es gibt Elektrik, Mechanik rotatorisch und translatorisch, die Wandler zwischen den Domänen und Mehrkörpersysteme in 3D
(wie Simscape Multibody, Abschnitt [Mehrkörper](#mehrkörper-3d)) und Hydraulik ([Abschnitt](#hydraulik)) und der
Antriebsstrang eines Fahrzeugs ([Abschnitt](#antriebsstrang)).

- Code: `dotnet/MatPerfekt.Compiler/Simulation/Physical.cs` (Netz, Löser), `PhysicalLibrary.cs` (Bauteile)
- Tests: `PhysicalTests.cs` (gegen analytische Lösungen und gleiche Systeme aus kausalen Blöcken), `web/test/physical.test.ts`
- Bibliothek: „Physik: Elektrik“, „Physik: Mechanik rotatorisch“, „Physik: Mechanik translatorisch“, „Physik: Wandler“,
  „Physik: Hydraulik“ (Code `Hydraulics.cs`, Tests `HydraulicsTests.cs` und `web/test/hydraulics.test.ts`),
  „Physik: Mehrkörper“ (Code `Multibody.cs`, Tests `MultibodyTests.cs` und `web/test/multibody.test.ts`),
  „Physik: Antriebsstrang“ (Code `Driveline.cs`, Tests `DrivelineTests.cs` und `web/test/driveline.test.ts`)

Die Beispiele hier laufen als Test (`npm run test:docs`).

## Anschlüsse und Verbindungen

| Domäne | Potentialgröße (über) | Flussgröße (durch) | Farbe |
|---|---|---|---|
| Elektrik | Spannung in V | Strom in A | blau |
| Mechanik rotatorisch | Winkelgeschwindigkeit in rad/s | Moment in N·m | grün |
| Mechanik translatorisch | Geschwindigkeit in m/s | Kraft in N | braun |
| Hydraulik | Druck in bar (gegen den Tank) | Volumenstrom in L/min | türkis |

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
In den Zwischenstufen des Solvers halten die Ausgänge des Netzes ihren Wert.

- Newton rechnet erst ungedämpft (schnell, robust an Knicken wie Anschlägen). Konvergiert es nicht, rechnet es vom selben
  Startwert noch einmal gedämpft: Der Schritt wird halbiert, solange das Residuum nicht kleiner wird. Das hilft bei steilen,
  glatten Kennlinien (Kupplung beim Haften, Reifen). Zeilen und Spalten der Jacobi-Matrix werden in beiden Fällen skaliert.
- Anfangswerte (Spannung am Kondensator, Geschwindigkeit einer Masse …) gelten unmittelbar vor t = 0. Ein Ausgleichsschritt
  bei t = 0 (Euler rückwärts mit 10⁻⁶ der Schrittweite) macht sie zueinander passend. Widersprechen sie sich, etwa bei zwei
  starr verbundenen Massen mit verschiedener Geschwindigkeit, gleicht dieser Schritt sie wie ein Stoß aus. Dabei bleiben
  Impuls und Ladung erhalten.
- Ohne Rückführung von den Sensoren zu den Quellen rechnet das Netz immer mit den aktuellen Eingängen (Durchgriff).
- In einem Regelkreis über das Netz (Sensor → Regler → gesteuerte Quelle) prüft der Kern den Durchgriff je zurückgeführtem
  Ausgang. Hängt keiner davon sofort von einem Eingang ab, rechnet das Netz mit den Eingängen des vorigen Schritts, sonst gäbe
  es eine algebraische Schleife. Das ist eine Verzögerung um eine Schrittweite wie bei einem Abtastregler. Hängt ein
  zurückgeführter Sensor sofort von der Quelle ab (Spannungsteiler), rechnet das Netz mit Durchgriff, und es bleibt eine
  algebraische Schleife.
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

## Mehrkörper (3D)

Starre Körper, verbunden über Gelenke, in drei Dimensionen wie Simscape Multibody. Die Anschlüsse sind hier **Rahmen**
(Koordinatensysteme, violett): Eine Leitung zwischen zwei Rahmen-Anschlüssen heißt, dass beide Rahmen zusammenfallen.

| Block | Simscape Multibody | Anschlüsse und Parameter |
|---|---|---|
| Welt | World Frame, Mechanism Configuration | rechts der Weltrahmen (z nach oben); Schwerkraft [x y z] in m/s² |
| Starre Verschiebung | Rigid Transform | links Basis, rechts Folgerahmen; Verschiebung [x y z] in m, Drehung um Drehachse um Winkel in Grad |
| Körper | Solid (Brick, Cylinder, Sphere) | Quader, Zylinder (längs z) oder Kugel, Mittelpunkt im Rahmen; Masse, Trägheit aus der Form; Farbe für die 3D-Ansicht |
| Drehgelenk | Revolute Joint | dreht den Folgerahmen um z des Basisrahmens; Eingang Moment, Ausgänge q in rad und q̇; q0, qd0, Feder, Ruhelage, Dämpfung |
| Schubgelenk | Prismatic Joint | schiebt längs z; Eingang Kraft, Ausgänge q in m und q̇ |
| Lagesensor | Transform Sensor | Ausgänge x, y, z des Rahmens in der Welt |
| Äußere Kraft | External Force and Torque | Eingänge Fx, Fy, Fz in Weltkoordinaten, greift im Ursprung des Rahmens an |

- Von jeder Welt aus muss ein **Baum** entstehen: jedes Gelenk und jede Verschiebung höchstens einmal auf dem Weg von der Welt.
  Geschlossene Ketten (Viergelenk) sind noch ein Fehler. Ein Rahmen darf viele Leitungen haben (Verzweigung).
- Ein Gelenk ohne Antrieb (Eingang frei) läuft frei, das ist keine Warnung.
- Gerechnet wird in Gelenkkoordinaten (Featherstone): Bewegungsgleichung H(q)·q̈ + C(q, q̇) = τ mit dem rekursiven
  Newton-Euler-Verfahren für C und dem Composite-Rigid-Body-Verfahren für H. Die Zustände q, q̇ integriert der Solver
  des Modells wie jeden anderen Zustand (am besten Runge-Kutta).
- **3D-Ansicht**: Doppelklick auf die Welt öffnet sie. Ziehen dreht, das Mausrad zoomt, Iso/Vorn/Seite/Oben stellen die
  Blickrichtung ein (wie `view(az, el)`). Der Schieber wählt den Zeitpunkt, „Abspielen“ zeigt die Bewegung in Echtzeit.
  Beim schrittweisen Simulieren und in Echtzeit zeigt sie den aktuellen Stand.
- Beispiel: `examples/modelle/doppelpendel-3d.mpm.json` (Doppelpendel aus zwei Stäben mit Kugel, XY-Graph der Bahn).

Ein Pendel: Die Welt zieht nach −z, das Gelenk dreht um z. Darum dreht eine Verschiebung vor dem Gelenk den Basisrahmen um
90° um x, dann zeigt dessen z waagrecht und das Pendel schwingt in der x-z-Ebene. Der Arm geht im gedrehten Rahmen
längs −y, das ist in der Welt nach unten.

```csharp test
var m = new Model(4, 1e-3);
var welt = m.Add("MbWorld", null, "Welt");
var achse = m.Add("MbTransform", new { Drehachse = new[] { 1.0, 0, 0 }, Winkel = 90 }, "Achse");
var g = m.Add("MbRevolute", new { q0 = 0.2 }, "Gelenk");
var arm = m.Add("MbTransform", new { Verschiebung = new[] { 0, -0.5, 0 } }, "Arm");
var kugel = m.Add("MbSolid", new { Form = 2, Abmessungen = new[] { 0.01, 0, 0 }, Masse = 1 }, "Kugel");
var s = m.Add("MbSensor", null, "Lage");
var q = m.Add("SubOut", null, "q");
var z = m.Add("SubOut", null, "z");
m.Connect(welt, achse).Connect(achse, g.In(1))              // Rahmen: Welt → Achse → Gelenk (Basis links, Eingang 2)
 .Connect(g.Out(2), arm).Connect(arm, kugel).Connect(arm, s) // Folgerahmen (Ausgang 3) → Arm → Kugel und Sensor
 .Connect(g.Out(0), q).Connect(s.Out(2), z);
var res = Sim(m);
var y = res.Out["q"];
// Periode aus den Nulldurchgängen von + nach −
var nd = new List<double>();
for (int k = 1; k < y.Y.Length; k++) if (y.Y[k - 1] > 0 && y.Y[k] <= 0) nd.Add(y.T[k - 1] + y.Y[k - 1] / (y.Y[k - 1] - y.Y[k]) * 1e-3);
var T = (nd[^1] - nd[0]) / (nd.Count - 1);
Print($"Periode {T:F4} s, 2π·√(l/g)·(1 + θ₀²/16) = {2 * Math.PI * Math.Sqrt(0.5 / 9.81) * (1 + 0.04 / 16):F4} s");
Print($"z am Anfang {res.Out["z"].Y[0]:F4} m = −l·cos θ₀");
Plot(y.T, y.Y, "q in rad");
```

```text
Periode 1.4222 s, 2π·√(l/g)·(1 + θ₀²/16) = 1.4220 s
z am Anfang -0.4900 m = −l·cos θ₀
```

## Hydraulik

Isotherme Flüssigkeit (Öl) wie die Bibliothek „Isothermal Liquid“ von Simscape, aber in den Einheiten der Praxis: **Druck in bar**
gegen den Tank, **Volumenstrom in L/min**, Flächen in cm² bzw. mm², Volumen in L, Fördervolumen in cm³/U. Diese Einheiten halten
die Zahlen im Newton-Verfahren ähnlich groß (in Pa und m³/s lägen sie zwölf Zehnerpotenzen auseinander). Die Wandler zur Mechanik
rechnen um: F = 10⁵·p·A, Q = 60 000·A·v, M = V·Δp/(20π).

| Simscape (Isothermal Liquid) | MatPerfekt | Kennlinie |
|---|---|---|
| Reservoir | Tank | Druck 0 (Referenz) |
| Pressure Source, Flow Rate Source (auch gesteuert) | Druckquelle, Volumenstromquelle | wie die elektrischen Quellen, Plus rechts |
| Pressure Sensor, Flow Rate Sensor | Drucksensor, Durchflusssensor | p rechts − links, Q von links nach rechts |
| Orifice, Variable Orifice | Blende, Drossel (Eingang 0…1) | Q = Cd·A·√(2Δp/ρ), unter dem Übergangsdruck linear |
| Pipe (laminar) | Leitung | Hagen-Poiseuille Q = π d⁴ Δp / (128 ν ρ L) |
| Constant Volume Chamber | Volumen | Q = V/β·dp/dt gegen den Tank |
| Pressure Relief Valve | Druckbegrenzungsventil | ab Einstelldruck linear bis zum Nennvolumenstrom |
| Check Valve | Rückschlagventil | ab Öffnungsdruck Leitwert, rückwärts nur Leckage |
| 4-Way Directional Valve | 4/3-Wegeventil (gesperrte Mitte) | Eingang u: +1 P→A, B→T; −1 P→B, A→T; je Kante eine Blende nach Datenblatt (Q bei Δp) |
| Double-/Single-Acting Actuator | Zylinder doppelt-/einfachwirkend | kompressible Kammern, Anschläge an beiden Enden |
| Fixed-Displacement Pump/Motor | Konstantpumpe, Konstantmotor | Q = V·n, M = V·Δp/(20π), Leckage, Wirkungsgrad |

- Jeder Zylinder braucht eine **Mechanische Referenz** am Gehäuse (rechts der zweite Anschluss), die Stange (rechts der erste)
  treibt eine Masse oder eine Mechanik. Der Ausfahrweg beginnt bei x0 und bleibt zwischen 0 und dem Hub.
- Ein abgeschlossenes Ölvolumen ohne Kompressibilität ist starr; ein **Volumen** an Druckleitungen macht den Druckaufbau sichtbar
  und das Netz gutmütiger. Zylinderkammern sind schon kompressibel (Totvolumen, β).
- Beispiel: `examples/modelle/hydraulik-hubwerk.mpm.json` (Pumpe, Druckbegrenzung, 4/3-Ventil, Zylinder hebt 500 kg).

Ein einfachwirkender Zylinder (20 cm², Hub 0,3 m) hebt 2000 N mit 12 L/min. Er fährt mit v = 12/(60 000 · 0,002) = 0,1 m/s aus,
der Druck ist F/A = 10 bar. Am Anschlag steigt der Druck, bis das Druckbegrenzungsventil bei 50 bar den ganzen Strom abnimmt.

```csharp test
var m = new Model(5, 1e-3);
var tank = m.Add("HydraulicReference", null, "Tank");
var n = m.Add("PhysicalNode", null, "T");
var pumpe = m.Add("HydraulicFlowSource", new { Q = 12 }, "Pumpe");
var dbv = m.Add("ReliefValve", new { Einstelldruck = 50, Regelbereich = 2, Nennvolumenstrom = 60 }, "DBV");
var tank2 = m.Add("HydraulicReference", null, "Tank2");
var zyl = m.Add("SingleActingCylinder", new { Kolbenflaeche = 20, Hub = 0.3 }, "Zylinder");
var last = m.Add("Mass", new { m = 50 }, "Last");
var gestell = m.Add("PhysicalNode", null, "Gestell");
var fest = m.Add("TranslationalReference", null, "Fest");
var g = m.Add("Constant", new { Wert = -2000 }, "Gewicht");
var f = m.Add("ForceSource", null, "Kraft");
var weg = m.Add("TranslationalMotionSensor", null, "Weg");
var druck = m.Add("PressureSensor", null, "Druck");
var x = m.Add("SubOut", null, "x");
var p = m.Add("SubOut", null, "p");
m.Connect(n, tank).Connect(n, pumpe).Connect(n, druck)                 // Tankseite der Pumpe und des Sensors
 .Connect(pumpe, zyl).Connect(pumpe, dbv).Connect(dbv, tank2).Connect(druck.Out(1), zyl)
 .Connect(zyl.Out(0), last).Connect(zyl.Out(1), gestell).Connect(gestell, fest)  // Stange an die Last, Gehäuse fest
 .Connect(g, f).Connect(gestell, f.In(1)).Connect(f, last)                       // Gewichtskraft auf die Last
 .Connect(gestell, weg).Connect(weg.Out(2), last)
 .Connect(weg.Out(1), x).Connect(druck, p);
var r = Sim(m);
Print($"nach 2 s: x = {r.Out["x"].Y[2000]:F3} m, p = {r.Out["p"].Y[2000]:F2} bar");
Print($"am Ende: x = {r.Out["x"].Y[^1]:F4} m, p = {r.Out["p"].Y[^1]:F2} bar (50 + 2·12/60 = 50,4)");
Plot(r.Out["p"].T, r.Out["p"].Y, "p in bar");
```

```text
nach 2 s: x = 0.200 m, p = 10.00 bar
am Ende: x = 0.3001 m, p = 50.40 bar (50 + 2·12/60 = 50,4)
```

## Antriebsstrang

Längsdynamik eines Fahrzeugs wie die Simscape-Bibliothek „Driveline“, in der rotatorischen und translatorischen Mechanik
(Anschlüsse grün und braun). Steuergrößen sind Signale: Kupplungspedal, Bremse, Gang, Fahrpedal, Sollmoment.

| Simscape Driveline | MatPerfekt | Kennlinie |
|---|---|---|
| Disk Friction Clutch | Kupplung (Eingang Anpressung 0…1) | M = u·M_max·tanh(Δω/ω_s): Schleifen und Haften ohne Umschalten |
| Double-Shoe Brake, Disc Brake | Bremse (Eingang 0…1) | gegen das Gehäuse, wie die Kupplung gegen eine stehende Welle |
| Simple Transmission, Gear-Selectable Transmission | Schaltgetriebe (Eingang Gang, 0 Leerlauf) | ω_ein = i·ω_aus, Wirkungsgrad η in Zugrichtung |
| Differential (offen) | Differential | ω_ein = n·(ω_L + ω_R)/2, jedes Rad n·M/2 |
| Tire (Magic Formula) | Reifen | F = F_z·D·sin(C·atan(Bκ − E(Bκ − atan Bκ))), κ = (ωr − v)/max(\|v\|, v_min) |
| Vehicle Body (längs) | Fahrzeug | m·dv/dt = F − f_R·m·g·cos α − m·g·sin α − ½ρ·c_wA·v\|v\| |
| Generic Engine | Verbrennungsmotor (Eingang Fahrpedal 0…1) | Volllastkurve über der Drehzahl, Schleppmoment, Abwürgen; Ausgänge n in 1/min, P in kW |
| Motor & Drive (System Level) | Elektromotor (Eingang Sollmoment) | begrenzt auf ±M_max und ±P_max/\|ω\|; Ausgang elektrische Leistung in kW |

- Motoren, Rad und Fahrzeug haben nur einen Anschluss (links) und beziehen sich von selbst auf die Referenz wie Trägheit
  und Masse. Rad: eine **Trägheit** an der Radnabe, dazu der Reifen zwischen Nabe und Fahrzeug.
- Kupplung und Schaltgetriebe vor dem ersten Hauptschritt: Die Eingänge sind noch 0, die Kupplung also offen, der Gang
  Leerlauf. Die Eingangswelle des Getriebes hat darum eine kleine Trägheit J, sonst wäre die Welle unbestimmt.
- Drehzahlregler um den Motor (Drehzahl → Regler → Fahrpedal) sind keine algebraische Schleife: Die Drehzahl folgt aus dem
  Zustand. Dass die Leistung sofort vom Pedal abhängt, stört nicht, solange sie nicht zurückgeführt wird. Der Kern prüft
  den Durchgriff je Ausgang des Netzes, der zurückgeführt wird.
- Beispiele: `examples/modelle/formula-student-beschleunigung.mpm.json` (E-Motor, Differential, zwei Reifen, 0–100 km/h
  und 75 m) und `examples/modelle/traktor-anfahren.mpm.json` (Diesel mit P-Drehzahlregler, Kupplungspedal, Schaltgetriebe,
  Grubber als Coulomb-Reibung).

Ein Elektromotor treibt mit 100 N·m ein Rad (r = 0,3 m, J = 1 kg·m², Läufer 0,05 kg·m²) an einem Fahrzeug von 300 kg
ohne Roll- und Luftwiderstand. Bei gleichbleibendem Schlupf ist a = (M/r)/(m + J/r²) = 333,3/311,67 = 1,0695 m/s²,
nach 5 s also v = 5,35 m/s. Der Schlupf κ = (ωr − v)/v stellt sich so ein, dass der Reifen die Kraft m·a = 321 N überträgt.

```csharp test
var m = new Model(5, 1e-3);
var soll = m.Add("Constant", new { Wert = 100 }, "Sollmoment");
var motor = m.Add("ElectricMotor", new { Maximalmoment = 200, Maximalleistung = 50, J = 0.05 }, "Motor");
var nabe = m.Add("PhysicalNode", null, "Nabe");
var rad = m.Add("Inertia", new { J = 1 }, "Rad");
var reifen = m.Add("Tire", new { Radius = 0.3, Radlast = 3000 }, "Reifen");
var fzg = m.Add("PhysicalNode", null, "Fzg");
var wagen = m.Add("VehicleBody", new { Masse = 300, cwA = 0, Rollwiderstand = 0 }, "Wagen");
var boden = m.Add("PhysicalNode", null, "Boden");
var fest = m.Add("TranslationalReference", null, "Fahrbahn");
var fahrt = m.Add("TranslationalMotionSensor", null, "Fahrt");
var v = m.Add("SubOut", null, "v");
m.Connect(soll, motor).Connect(nabe, motor.In(1)).Connect(nabe, rad).Connect(nabe, reifen)
 .Connect(reifen, fzg).Connect(fzg, wagen)
 .Connect(boden, fest).Connect(boden, fahrt).Connect(fahrt.Out(2), fzg).Connect(fahrt, v);
var r = Sim(m);
Print($"v nach 5 s: {r.Out["v"].Y[^1]:F3} m/s (von Hand 5,35)");
Plot(r.Out["v"].T, r.Out["v"].Y, "v in m/s");
```

```text
v nach 5 s: 5.346 m/s (von Hand 5,35)
```
