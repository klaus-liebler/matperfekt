// Segelboot mit Seitenwind nur mit Diagramm-Mitteln (wie in MATLAB mit patch, hgtransform und animatedline):
// Rumpf und Kajüte als Patch, Ruder als Linie in einer eigenen Gruppe, Kurs und Lage über Hgtransform/Makehgtform,
// Kielwasser als Animatedline. Drawnow zeigt den Zwischenstand schon während des Laufs, Pause gibt den Takt vor.
// Ablauf: 0–8 s ruhige See, ab 8 s Seitenwind (Boot driftet weg), ab 20 s regelt der Autopilot zurück zur Route.
// Dasselbe Boot als Animationsfläche mit Bedienelementen: Tutorial Regelungstechnik-Labor, Versuch „boot“.

// Boot und Autopilot als Blöcke (wie im Tutorial): Winkel in Grad, Weg in m, Fahrt 6 m/s
var m = new Model(double.PositiveInfinity, 0.01);
BlockRef B(string typ, object p, string id = null) => m.Add(typ, p, id);
BlockRef Kette(params BlockRef[] b) { m.Chain(b); return b[^1]; }
var windstaerke = B("Constant", new { Wert = 0 }, "Wind");
var boe = B("Product", null, "Boeen");
m.Connect(windstaerke, boe.In(0)); m.Connect(B("Sine", new { Amplitude = 0.25, Frequenz_Hz = 1.7 / (2 * Math.PI), Offset = 1 }), boe.In(1));
var ziel = B("Sum", new { Vorzeichen2 = 1 });
var ruder = Kette(ziel, B("Saturation", new { Min = -30, Max = 30 }), B("PT1", new { K = 1, T = 0.2 }, "Ruder"));
var dreh = B("Sum", new { Vorzeichen2 = 1 });
Kette(ruder, B("Gain", new { K = 0.9 }), dreh); m.Connect(Kette(boe, B("Gain", new { K = 1.6 })), dreh.In(1));
var rate = Kette(dreh, B("PT1", new { K = 1, T = 1.2 }, "Drehrate"));
var psi = Kette(rate, B("IntegratorLimited", new { Startwert = 0, Min = -85, Max = 85 }, "Kurs"));
var bogen = Kette(psi, B("Gain", new { K = Math.PI / 180 }));
var sin = Kette(bogen, B("MathFcn", new { Funktion = 0 }));
var x = Kette(bogen, B("MathFcn", new { Funktion = 1 }), B("Gain", new { K = 6 }), B("Integrator", new { Startwert = 0 }, "x"));
var y = Kette(sin, B("Gain", new { K = 6 }), B("Integrator", new { Startwert = 0 }, "y"));
// Autopilot (Kaskade): Sollkurs aus Abstand und Quergeschwindigkeit, dann PID-Kursregler
var sollSumme = B("Sum", new { Vorzeichen2 = 1 });
Kette(y, B("Gain", new { K = -3 }), sollSumme); m.Connect(Kette(sin, B("Gain", new { K = -24 })), sollSumme.In(1));
var soll = Kette(sollSumme, B("Saturation", new { Min = -30, Max = 30 }));
var e = B("Sum", new { Vorzeichen2 = -1 });
m.Connect(soll, e.In(0)); m.Connect(psi, e.In(1));
var integralAn = B("Gain", new { K = 0 }, "I_an");
var summe = Kette(e, integralAn, B("Gain", new { K = 0.35 }), B("IntegratorLimited", new { Startwert = 0, Min = -25, Max = 25 }));
var pi = B("Sum", new { Vorzeichen2 = 1 }); var pid = B("Sum", new { Vorzeichen2 = -1 });
Kette(e, B("Gain", new { K = 1.2 }), pi); m.Connect(summe, pi.In(1));
m.Connect(pi, pid.In(0)); m.Connect(Kette(rate, B("Gain", new { K = 1.5 })), pid.In(1));
var autopilot = Kette(pid, B("Gain", new { K = 0 }, "Autopilot_an"));
m.Connect(autopilot, ziel.In(0));
m.Connect(B("Constant", new { Wert = 0 }), ziel.In(1));
foreach (var (name, b) in new[] { ("x", x), ("y", y), ("psi", psi), ("ruder", ruder) }) m.Connect(b, B("ToWorkspace", new { Variable = name }));

// Bühne: Sollroute, Kielwasser, Boot (Gruppe) mit Rumpf, Kajüte und Ruder (eigene Gruppe im Boot)
Figure("Segelboot");
Title("Steuern: ruhige See");
XLabel("x in m"); YLabel("y in m");
AxisEqual(); Axis(-10, 310, -45, 45);
Plot(new[] { -10.0, 310 }, new[] { 0.0, 0 }, null, "dash", "#4a5560", 1.5);
Text(-8, 3, "Sollroute", "#4a5560");
var kielwasser = Animatedline("#7fb3d5", 3, maxPoints: 400);
var boot = Hgtransform();
// Rumpf: zwei Bögen von Bug (4|0) zum Heck (−3|±1,3), wie der Pfad im Tutorial
var t = Linspace(0, 1, 12);
double Bogen(double a, double c, double b, double s) => (1 - s) * (1 - s) * a + 2 * (1 - s) * s * c + s * s * b;
var rumpfX = t.Select(s => Bogen(4, 1, -3, s)).Concat(t.Select(s => Bogen(-3, 1, 4, s))).ToArray();
var rumpfY = t.Select(s => Bogen(0, 1.8, 1.3, s)).Concat(t.Select(s => Bogen(-1.3, -1.8, 0, s))).ToArray();
Patch(boot, rumpfX, rumpfY, "white", "#1d252c", 1, 1.5);
Patch(boot, new[] { -1.8, 0.4, 0.4, -1.8 }, new[] { -0.7, -0.7, 0.7, 0.7 }, "#0082c8", "none");
var ruderGruppe = Hgtransform(boot);
Plot(ruderGruppe, new[] { 0.0, -1.8 }, new[] { 0.0, 0 }, "#d96a00", 4);

var sim = Start(m);
const double dt = 0.1, Gross = 4;
while (sim.Time < 50 - 1e-9)
{
    double zeit = sim.Time;
    double wind = zeit >= 8 ? 3 : 0;
    bool regeln = zeit >= 20;
    windstaerke["Wert"] = wind;
    autopilot["K"] = regeln ? 1 : 0; integralAn["K"] = regeln ? 1 : 0;
    sim.Advance(dt);
    double px = sim["x"], py = sim["y"], kurs = sim["psi"], r = sim["ruder"];
    // Boot vierfach vergrößert, damit es auf 300 m Strecke zu sehen ist: erst skalieren, dann drehen, dann verschieben
    boot.Matrix = Makehgtform("translate", new[] { px, py, 0 }, "zrotate", kurs * Math.PI / 180, "scale", Gross);
    ruderGruppe.Matrix = Makehgtform("translate", new[] { -3.0, 0, 0 }, "zrotate", -r * Math.PI / 180);
    kielwasser.AddPoints(px - 3 * Gross * Math.Cos(kurs * Math.PI / 180), py - 3 * Gross * Math.Sin(kurs * Math.PI / 180));
    Title(regeln ? $"Regeln: Autopilot, Wind {Decimal(wind, 0)} m/s, Abstand {Decimal(Math.Abs(py), 1)} m"
        : wind > 0 ? $"Steuern: Seitenwind {Decimal(wind, 0)} m/s, Abstand {Decimal(Math.Abs(py), 1)} m" : "Steuern: ruhige See");
    Drawnow();
    Pause(0.03);
}
Print($"Nach {Decimal(sim.Time, 0)} s: Abstand zur Sollroute {Decimal(Math.Abs(sim["y"]), 2)} m, Kurs {Decimal(sim["psi"], 1)}°");
