// Steuern oder regeln? Segelboot mit Seitenwind; der Autopilot regelt Kurs und Abstand zur Sollroute (Kaskade).
var modus = Choice("Am Ruder", "Steuerung: Ruder steht fest", "Regelung: Autopilot", "Sie selbst");
var wind = Slider("Seitenwind", -10, 10, 0, "m/s", 1);
var hand = Slider("Ihr Ruder", -30, 30, 0, "°", 0);

double kamera = 0;

// Boot und Autopilot als Blöcke. Winkel in Grad, Weg in Bildpunkten (10 Bildpunkte = 1 m), Fahrt 60 Bildpunkte je Sekunde.
var m = new Model(double.PositiveInfinity, 0.01);
BlockRef B(string typ, object p, string id = null) => m.Add(typ, p, id);
BlockRef Kette(params BlockRef[] b) { m.Chain(b); return b[^1]; }
// Böiger Wind: Windstärke · (1 + 0,25·sin 1,7t), dreht das Boot mit 1,6 °/s je m/s
var windstaerke = B("Constant", new { Wert = 0 }, "Wind");
var boe = B("Product", null, "Boeen");
m.Connect(windstaerke, boe.In(0)); m.Connect(B("Sine", new { Amplitude = 0.25, Frequenz_Hz = 1.7 / (2 * Math.PI), Offset = 1 }), boe.In(1));
// Ruder: Stellwinkel ±30°, folgt mit 0,2 s; Drehrate des Boots: P-T1 (1,2 s) aus Ruder und Wind; Kurs: Integral der Drehrate
var ziel = B("Sum", new { Vorzeichen2 = 1 }, "Ruder_Sollwert");
var ruder = Kette(ziel, B("Saturation", new { Min = -30, Max = 30 }), B("PT1", new { K = 1, T = 0.2 }, "Ruder"));
var dreh = B("Sum", new { Vorzeichen2 = 1 });
Kette(ruder, B("Gain", new { K = 0.9 }), dreh); m.Connect(Kette(boe, B("Gain", new { K = 1.6 })), dreh.In(1));
var rate = Kette(dreh, B("PT1", new { K = 1, T = 1.2 }, "Drehrate"));
var psi = Kette(rate, B("IntegratorLimited", new { Startwert = 0, Min = -85, Max = 85 }, "Kurs"));
var bogen = Kette(psi, B("Gain", new { K = Math.PI / 180 }));
var sin = Kette(bogen, B("MathFcn", new { Funktion = 0 }, "sin_Kurs"));
var x = Kette(bogen, B("MathFcn", new { Funktion = 1 }, "cos_Kurs"), B("Gain", new { K = 60 }), B("Integrator", new { Startwert = 0 }, "x"));
var y = Kette(sin, B("Gain", new { K = 60 }), B("Integrator", new { Startwert = 0 }, "y"));
// Autopilot als Kaskade: Aus Abstand y und Quergeschwindigkeit (6 m/s · sin Kurs) ein Sollkurs zurück zur Route (±30°),
// dann PID-Kursregler: 1,2·e + 0,35·∫e (±25°) − 1,5·Drehrate
var sollSumme = B("Sum", new { Vorzeichen2 = 1 });
Kette(y, B("Gain", new { K = -0.3 }), sollSumme); m.Connect(Kette(sin, B("Gain", new { K = -24 })), sollSumme.In(1));
var soll = Kette(sollSumme, B("Saturation", new { Min = -30, Max = 30 }, "Sollkurs"));
var e = B("Sum", new { Vorzeichen2 = -1 }, "e");
m.Connect(soll, e.In(0)); m.Connect(psi, e.In(1));
var integralAn = B("Gain", new { K = 0 }, "I_an");
var summe = Kette(e, integralAn, B("Gain", new { K = 0.35 }), B("IntegratorLimited", new { Startwert = 0, Min = -25, Max = 25 }, "I_Anteil"));
var pi = B("Sum", new { Vorzeichen2 = 1 }); var pid = B("Sum", new { Vorzeichen2 = -1 });
Kette(e, B("Gain", new { K = 1.2 }), pi); m.Connect(summe, pi.In(1));
m.Connect(pi, pid.In(0)); m.Connect(Kette(rate, B("Gain", new { K = 1.5 })), pid.In(1));
var autopilot = Kette(pid, B("Gain", new { K = 0 }, "Autopilot_an"));
m.Connect(autopilot, ziel.In(0));
var handruder = B("Constant", new { Wert = 0 }, "Hand");
m.Connect(handruder, ziel.In(1));
foreach (var (name, b) in new[] { ("x", x), ("y", y), ("psi", psi), ("ruder", ruder), ("soll", soll) }) m.Connect(b, B("ToWorkspace", new { Variable = name }));
var sim = Start(m);
const double Bx = 336, Mitte = 200, Rand = 132;   // Boot steht bei 42 % der Breite, die Kamera folgt erst am Rand

var see = Scene(new {
    width = 800, height = 400, background = "#d7ebf5",
    objects = new object[] {
        // Wellen: Muster, das mit dem Boot mitläuft
        new { type = "tile", dx = 90, dy = 120, ox = "mod(336 - x, 90)", oy = "mod(200 - kamera, 120)", children = new object[] {
            new { type = "line", x1 = 0, y1 = 25, x2 = 16, y2 = 25, stroke = "#b3d5e6", lineWidth = 2 },
            new { type = "line", x1 = 45, y1 = 85, x2 = 61, y2 = 85, stroke = "#b3d5e6", lineWidth = 2 } } },
        new { type = "line", x1 = "left", y1 = "200 - kamera", x2 = "right", y2 = "200 - kamera", stroke = "#4a5560", lineWidth = 2, dash = new[] { 8, 6 } },
        new { type = "text", x = "left + 10", y = "192 - kamera", text = "Sollroute", fill = "#4a5560", size = 13 },
        // Kielwasser in Weltkoordinaten
        new { type = "group", x = "336 - x", y = "200 - kamera", children = new object[] {
            new { type = "trace", x = "x", y = "y", max = 500, reset = "neu", stroke = "white", lineWidth = 4 } } },
        new { type = "group", x = 336, y = "200 + y - kamera", rotate = "psi", children = new object[] {
            new { type = "line", x1 = -30, y1 = 0, x2 = "-30 - 18*cosd(ruder)", y2 = "18*sind(ruder)", stroke = "#d96a00", lineWidth = 5 },
            new { type = "path", d = "M40 0 Q10 -18 -30 -13 L-30 13 Q10 18 40 0 Z", fill = "white", stroke = "#1d252c", lineWidth = 1.5 },
            new { type = "rect", x = -18, y = -7, w = 22, h = 14, r = 3, fill = "#0082c8", stroke = "none" } } },
        // Wind: vier Pfeile in Windrichtung, Länge nach Stärke
        new { type = "group", visible = "abs(wind) > 0.05", children = Enumerable.Range(0, 4).Select(i => (object)new {
            type = "arrow", x1 = $"right - 120 + {26 * i}", y1 = "200 - sign(wind)*(18 + 4*abs(wind))/2", x2 = $"right - 120 + {26 * i}", y2 = "200 + sign(wind)*(18 + 4*abs(wind))/2",
            stroke = "#8a4fc7", lineWidth = 3, head = 12 }).Append(new { type = "text", x = "right - 96", y = "200 + (18 + 4*abs(wind))/2 + 22", text = "Wind", fill = "#8a4fc7", size = 13 }).ToArray() },
    } }).Show(1.4);
var verlauf = Strip("Winkel in Grad", 30, new[] { "Sollkurs", "Kurs", "Ruder" }, new[] { "#4a5560", "#0082c8", "#d96a00" }, -60, 60, styles: new[] { "dash", "", "" });
int neu = 0;

Button("Boot zurücksetzen", () => {
    kamera = 0;
    sim.Restart();
    neu++;
    verlauf.Clear();
});

Live(dt => {
    hand.Enabled = modus == "Sie selbst";
    bool regeln = modus.Value.StartsWith("Regelung");
    autopilot["K"] = regeln ? 1 : 0; integralAn["K"] = regeln ? 1 : 0;
    handruder["Wert"] = modus == "Sie selbst" ? hand : 0;
    windstaerke["Wert"] = wind.Value;
    sim.Advance(dt);
    double px = sim["x"], py = sim["y"], kurs = sim["psi"], r = sim["ruder"], sk = regeln ? sim["soll"] : 0;
    kamera = py - Math.Clamp(py, -Rand, Rand);
    verlauf.Add(sim.Time, sk, kurs, r);
    foreach (var (n, v) in new[] { ("x", px), ("y", py), ("psi", kurs), ("ruder", r), ("wind", wind.Value), ("kamera", kamera), ("neu", (double)neu) }) Signal(n, v);
    Readout("Kurs", kurs, "°", 0);
    Readout("Ruder", r, "°", 0);
    Readout("Abstand zur Sollroute", Math.Abs(py) / 10, "m", 1);
});
