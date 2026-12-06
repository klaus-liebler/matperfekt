// Fliehkraftpendel: Ab einer Drehzahl hebt sich die Kugel ab und pendelt sich auf einen Winkel ein.
var om = Slider("Drehzahl ω", 0, 16, 8, "1/s", 1);
var l = Slider("Pendellänge l", 0.1, 0.5, 0.3, "m");
var d = Slider("Reibung", 0, 6, 1.2, "1/s", 1);
double dreh = 0;
const double g = 9.81;

// Bewegungsgleichung als Blöcke: φ″ = ω²/2·sin 2φ − g/l·sin φ − d·φ′ (zwei Integratoren, zwei Sinusblöcke).
// Der Winkel-Integrator ist unten bei 0,002 begrenzt: Eine winzige Auslenkung bleibt, sonst hinge die Kugel ewig in der Mitte.
var m = new Model(double.PositiveInfinity, 0.005);
var phi = m.Add("IntegratorLimited", new { Startwert = 0.05, Min = 0.002, Max = 3.1 }, "phi");
var dphi = m.Add("Integrator", new { Startwert = 0 }, "dphi");
var zwei = m.Add("Gain", new { K = 2 }, "zwei_phi");
var sin2 = m.Add("MathFcn", new { Funktion = 0 }, "sin_2phi");
var flieh = m.Add("Gain", new { K = 32.0 }, "Fliehkraft");
var sin1 = m.Add("MathFcn", new { Funktion = 0 }, "sin_phi");
var schwer = m.Add("Gain", new { K = g / 0.3 }, "Schwerkraft");
var reib = m.Add("Gain", new { K = 1.2 }, "Reibung");
var s1 = m.Add("Sum", new { Vorzeichen2 = -1 }); var s2 = m.Add("Sum", new { Vorzeichen2 = -1 });
m.Chain(zwei, sin2, flieh); m.Connect(phi, zwei); m.Connect(phi, sin1); m.Connect(sin1, schwer);
m.Connect(flieh, s1.In(0)); m.Connect(schwer, s1.In(1)); m.Connect(s1, s2.In(0)); m.Connect(reib, s2.In(1));
m.Connect(s2, dphi); m.Connect(dphi, phi); m.Connect(dphi, reib);
m.Connect(phi, m.Add("ToWorkspace", new { Variable = "phi" }));
var sim = Start(m);
double Grad(double r) => r * 180 / Math.PI;

// Zwei Kugeln an Stangen; Lage aus phi (Auslenkung), dreh (Drehwinkel) und der Länge
Scene(new {
    width = 340, height = 260, background = "white",
    objects = new object[] {
        new { type = "line", x1 = 170, y1 = 12, x2 = 170, y2 = 245, stroke = "#1d252c", lineWidth = 5 },
        new { type = "group", x = 170, y = 20, children = new[] { 0, 180 }.SelectMany(seite => new object[] {
            new { type = "line", x1 = 0, y1 = 0, x2 = $"(80 + 160*l)*sin(phi)*cosd(dreh + {seite})", y2 = "(80 + 160*l)*cos(phi)", stroke = "#5f6b76", lineWidth = 3 },
            new { type = "circle", x = $"(80 + 160*l)*sin(phi)*cosd(dreh + {seite})", y = "(80 + 160*l)*cos(phi)", r = $"12 + 2.5*sind(dreh + {seite})", fill = "#d96a00", stroke = "#1d252c", lineWidth = 1.5 },
        }).ToArray() },
    } }).Show();
var verlauf = Strip("Winkel φ in Grad", 15, new[] { "Gleichgewicht", "φ" }, new[] { "#4a5560", "#0082c8" }, 0, 92, styles: new[] { "dash", "" });

Live(dt => {
    flieh["K"] = om * om / 2; schwer["K"] = g / l; reib["K"] = d.Value;
    sim.Advance(dt);
    double winkel = sim["phi"];
    dreh += Grad(om * dt);
    double ruhe = om * om * l > g ? Grad(Math.Acos(g / (om * om * l))) : 0;
    verlauf.Add(sim.Time, ruhe, Grad(winkel));
    Signal("phi", winkel); Signal("dreh", dreh % 360); Signal("l", l);
    Readout("Winkel φ", Grad(winkel), "°", 0);
    Readout("Gleichgewicht", ruhe, "°", 0);
    Readout("Kugel hebt sich ab", Math.Sqrt(g / l), "1/s", 1);
});
