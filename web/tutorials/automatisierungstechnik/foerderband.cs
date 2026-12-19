// Übung Förderband mit Teilezählung: Programm auswählen, am Band ausprobieren und automatisch prüfen lassen
var setzen = Choice("Band ein mit", "S1", "NOT S1");
var ruecksetzen = Choice("Band aus mit", "S0", "NOT S0", "NOT S0 OR NOT B5");
var vorrang = Choice("Vorrang", "Setzen (SR)", "Rücksetzen (RS)");
var zaehlen = Choice("Zählen", "in jedem Zyklus mit B6 = 1", "bei steigender Flanke von B6");
var bruch0 = Toggle("Drahtbruch an S0", false);
var bruch1 = Toggle("Drahtbruch an S1", false);
var haube = Toggle("Schutzhaube offen", false);
double start = 0, stop = 0;
Button("S1 Start drücken", () => start = 0.5);
Button("S0 Stop drücken", () => stop = 0.5);
const double TZ = 0.02; // Zykluszeit

// Das Programm als Modell; die Eingänge liefert der Aufrufer (Konstanten am Band, Signalverläufe in der Prüfung)
Model Programm(Func<Model, string, BlockRef> eingang) {
    var m = new Model(double.PositiveInfinity, TZ);
    BlockRef s1 = eingang(m, "S1"), s0 = eingang(m, "S0"), b5 = eingang(m, "B5"), b6 = eingang(m, "B6");
    BlockRef Nicht(BlockRef b) { var n = m.Add("LogicalOperator", new { Operator = 5 }, "NICHT_" + b.Id); m.Chain(b, n); return n; }
    var s = setzen.Index == 0 ? s1 : Nicht(s1);
    BlockRef r = s0;
    if (ruecksetzen.Index == 1) r = Nicht(s0);
    if (ruecksetzen.Index == 2) { r = m.Add("LogicalOperator", new { Operator = 1 }, "ODER"); m.Connect(Nicht(s0), r.In(0)); m.Connect(Nicht(b5), r.In(1)); }
    var band = m.Add("RSFlipFlop", new { Vorrang = vorrang.Index == 0 ? 1 : 0 }, "Band");
    m.Connect(s, band.In(0)); m.Connect(r, band.In(1));
    // n := n + x je Zyklus; x ist B6 selbst oder die Flanke von B6
    BlockRef x = b6;
    if (zaehlen.Index == 1) { x = m.Add("EdgeDetect", new { Flanke = 0 }, "R_TRIG"); m.Chain(b6, x); }
    var plus = m.Add("Sum", new { Vorzeichen2 = 1 }, "n_plus_x"); var alt = m.Add("UnitDelay", new { Abtastzeit = TZ, Anfangswert = 0 }, "n_alt");
    m.Connect(x, plus.In(0)); m.Connect(alt, plus.In(1)); m.Chain(plus, alt);
    m.Connect(band, m.Add("ToWorkspace", new { Variable = "q" })); m.Connect(plus, m.Add("ToWorkspace", new { Variable = "n" }));
    return m;
}

// Automatische Prüfung: je Eingang die Zeiten, zu denen er umschaltet. Ruhelage: S1 = 0, S0 = 1, B5 = 1, B6 = 0
SimResult Fahre(params (string Name, double[] Wechsel)[] ablauf) {
    var m = Programm((mod, name) => {
        double ruhe = name is "S0" or "B5" ? 1 : 0;
        var w = ablauf.FirstOrDefault(a => a.Name == name).Wechsel ?? new double[0];
        return mod.Add("SignalEditor", new { Zeiten = new[] { 0.0 }.Concat(w).Append(100).ToArray(),
            Werte = Enumerable.Range(0, w.Length + 1).Select(i => i % 2 == 0 ? ruhe : 1 - ruhe).Append(0.0).ToArray(), Interpolation = 1 }, name);
    });
    m.StopTime = 8;
    return Simulate(m);
}
double Um(SimResult r, string v, double t) => r.Out[v].Y[(int)Math.Round(t / TZ)];
(string Name, bool Ok)[] Pruefe() {
    double[] ein = { 1, 1.3 };
    var normal = Fahre(("S1", ein), ("S0", new[] { 4, 4.3 }));
    var offen = Fahre(("S1", ein), ("B5", new[] { 3.0, 5 }));
    var draht = Fahre(("S1", ein), ("S0", new[] { 3.0 }));
    var beide = Fahre(("S1", new[] { 1.0, 3 }), ("S0", new[] { 1.5, 3.5 }));
    var teile = Fahre(("S1", ein), ("B6", new[] { 2, 2.4, 3.5, 3.9, 5, 5.4 }));
    return new[] {
        ("Start schaltet ein", Um(normal, "q", 0.5) == 0 && Um(normal, "q", 3) == 1),
        ("Stop schaltet aus", Um(normal, "q", 3) == 1 && Um(normal, "q", 5) == 0),
        ("Haube hält an, kein Wiederanlauf", Um(offen, "q", 2.5) == 1 && Um(offen, "q", 4) == 0 && Um(offen, "q", 6) == 0),
        ("Drahtbruch an S0 hält an", Um(draht, "q", 2.5) == 1 && Um(draht, "q", 4) == 0),
        ("Start und Stop zugleich: aus", Um(beide, "q", 1.3) == 1 && Um(beide, "q", 2.5) == 0),
        ("Drei Teile ergeben 3", Um(teile, "n", 7) == 3),
    };
}

const string Tinte = "#1d252c";
var o = new List<object> {
    new { type = "rect", x = 60, y = 150, w = 680, h = 14, r = 7, fill = "#5f6b76", stroke = Tinte },
    new { type = "circle", x = 68, y = 157, r = 14, fill = "#dde3e8", stroke = Tinte }, new { type = "circle", x = 732, y = 157, r = 14, fill = "#dde3e8", stroke = Tinte },
};
for (int i = 0; i < 4; i++) o.Add(new { type = "rect", x = $"60 + mod(weg + {160 * i}, 640)", y = 112, w = 40, h = 38, r = 3, fill = "#d9a441", stroke = Tinte });
o.AddRange(new object[] {
    new { type = "line", x1 = 560, y1 = 78, x2 = 560, y2 = 148, stroke = "B6 > 0.5 ? '#c23b3b' : '#f0a0a0'", lineWidth = 3, dash = new[] { 6, 5 } },
    new { type = "rect", x = 542, y = 56, w = 36, h = 22, r = 3, fill = "B6 > 0.5 ? '#ffd23f' : '#f3f6f8'", stroke = Tinte },
    new { type = "text", x = 586, y = 72, text = "B6 = {B6:0}", size = 15, fill = Tinte },
    new { type = "group", x = 150, y = 92, rotate = "B5 > 0.5 ? 0 : -35", children = new object[] { new { type = "rect", x = 0, y = -10, w = 300, h = 10, r = 3, fill = "#0082c8", stroke = Tinte, opacity = 0.7 } } },
    new { type = "line", x1 = 150, y1 = 92, x2 = 150, y2 = 148, stroke = "#0082c8", lineWidth = 4 },
    new { type = "text", x = 390, y = 70, text = "Haube B5 = {B5:0}", size = 14, fill = "#0072b0" },
    new { type = "text", x = 60, y = 30, text = "S1 = {S1:0}    S0 = {S0:0}", size = 16, bold = true, fill = Tinte },
    new { type = "text", x = 740, y = 34, text = "{zustand}", size = 18, bold = true, align = "right", fill = "q > 0.5 ? '#08703a' : '#5f6b76'" },
    new { type = "text", x = 640, y = 200, text = "Zähler: {n:0}", size = 22, bold = true, align = "center", fill = "#8a4fbf" },
});
for (int i = 0; i < 6; i++) o.Add(new { type = "text", x = 60 + 270 * (i % 2), y = 200 + 26 * (i / 2), text = "{p" + i + "}", size = 15, fill = $"ok{i} > 0.5 ? '#08703a' : '#b3261e'" });
Scene(new { width = 800, height = 270, background = "white", objects = o }).Show(1.5);
var strip = Strip("Zeitdiagramm (von oben: S1, S0, B5, B6, Band)", 20, new[] { "S1", "S0", "B5", "B6", "Band" }, new[] { "#0082c8", "#d96a00", "#4a5560", "#8a4fbf", "#12946a" }, -0.2, 5.2, styles: Enumerable.Repeat("stairs", 5).ToArray());

SimRun sim = null; string stand = ""; double weg = 60; int bestanden = 0;
var di = new Dictionary<string, BlockRef>();
void Laden() {
    var p = Pruefe();
    bestanden = p.Count(x => x.Ok);
    for (int i = 0; i < 6; i++) { Signal("p" + i, (p[i].Ok ? "✓ " : "✗ ") + p[i].Name); Signal("ok" + i, p[i].Ok ? 1 : 0); }
    sim = Start(Programm((mod, name) => di[name] = mod.Add("Constant", new { Wert = name is "S0" or "B5" ? 1 : 0 }, name)));
    sim.Advance(TZ); // der erste Zyklus, damit alle Signale einen Wert haben
    strip.Clear();
}
Button("Zähler auf 0", () => { stand = ""; });

Live(dt => {
    string neu = $"{setzen}|{ruecksetzen}|{vorrang}|{zaehlen}";
    if (neu != stand) { stand = neu; Laden(); }
    bool s1 = start > 0 && !bruch1, s0 = stop <= 0 && !bruch0;
    start -= dt; stop -= dt;
    // Teile sind 40 breit und 160 auseinander; die Lichtschranke steht bei 500 hinter dem Bandanfang
    double lage = (500 - weg % 160 + 640) % 160;
    bool b6 = lage < 40;
    di["S1"]["Wert"] = s1; di["S0"]["Wert"] = s0; di["B5"]["Wert"] = !haube; di["B6"]["Wert"] = b6;
    sim.Advance(dt);
    double q = sim["q"], n = sim["n"];
    weg += 90 * q * dt;
    strip.Add(sim.Time, 4 + (s1 ? 0.7 : 0), 3 + (s0 ? 0.7 : 0), 2 + (haube ? 0 : 0.7), 1 + (b6 ? 0.7 : 0), 0.7 * q);
    foreach (var (name, v) in new[] { ("S1", s1 ? 1.0 : 0), ("S0", s0 ? 1 : 0), ("B5", haube ? 0 : 1), ("B6", b6 ? 1 : 0), ("q", q), ("n", n), ("weg", weg) }) Signal(name, v);
    Signal("zustand", q > 0.5 ? "Band läuft" : "Band steht");
    Readout("Bestandene Prüfungen", $"{bestanden} von 6", bestanden == 6);
    Readout("Band", q > 0.5 ? "läuft" : "steht");
    Readout("Gezählte Teile", n, "", 0);
});
