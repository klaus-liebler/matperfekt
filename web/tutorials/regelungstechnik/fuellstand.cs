// Füllstandsstrecke mit Torricelli: nichtlineares Modell und um den Arbeitspunkt linearisiertes Modell nebeneinander.
const double Voll = 0.16;
var u = Slider("Pumpenspannung u_p", 0, 9, 4, "V", 1);
var A = Slider("Abflussquerschnitt", 2, 12, 6, "mm²", 1);

// Torricelli: A_T·h′ = K_P/ρ·u_p − A·√(2g·h), Tankquerschnitt A_T = 30 cm², Pumpe K_P = 2 g/(s·V)
double C1 = Math.Sqrt(2 * 9.81) / 30e-4, C2 = 2e-3 / (1000 * 30e-4);
double Ruhe(double up, double ab) => Math.Pow(C2 * up / (C1 * ab), 2);
(double H, double Pump, double Outlet) ap = (Ruhe(4, 6e-6), 4, 6e-6);

// Beide Modelle als Blöcke. Nichtlinear: h′ = C2·u − C1·A·√h. Linearisiert um den Arbeitspunkt (h₀, u₀, A₀):
// h′ = C2·(u − u₀) − C1·√h₀·(A − A₀) − C1·A₀/(2√h₀)·(h − h₀). Der Behälter ist 16 cm hoch (Integrator begrenzt).
var m = new Model(double.PositiveInfinity, 0.1);
var pumpe = m.Add("Constant", new { Wert = 4 }, "u_p");
var abfluss = m.Add("Constant", new { Wert = 6e-6 }, "A");
var zu = m.Add("Gain", new { K = C2 }, "Zufluss");
var bilanz = m.Add("Sum", new { Vorzeichen2 = -1 }, "Bilanz");
var h = m.Add("IntegratorLimited", new { Startwert = 0, Min = 0, Max = Voll }, "h");
var wurzel = m.Add("Sqrt", null, "Wurzel");
var mal = m.Add("Product", null, "A_mal_Wurzel");
var ab = m.Add("Gain", new { K = C1 }, "Abfluss");
m.Connect(pumpe, zu); m.Connect(zu, bilanz.In(0)); m.Connect(bilanz, h); m.Connect(h, wurzel);
m.Connect(wurzel, mal.In(0)); m.Connect(abfluss, mal.In(1)); m.Connect(mal, ab); m.Connect(ab, bilanz.In(1));
m.Connect(h, m.Add("ToWorkspace", new { Variable = "h" }));
var kU = m.Add("Gain", new { K = C2 }, "lin_u");
var kA = m.Add("Gain", new { K = 0.0 }, "lin_A");
var kH = m.Add("Gain", new { K = 0.0 }, "lin_h");
var rest = m.Add("Constant", new { Wert = 0.0 }, "lin_Arbeitspunkt");
var l1 = m.Add("Sum", new { Vorzeichen2 = -1 }); var l2 = m.Add("Sum", new { Vorzeichen2 = -1 }); var l3 = m.Add("Sum", new { Vorzeichen2 = 1 });
var hl = m.Add("IntegratorLimited", new { Startwert = 0, Min = 0, Max = Voll }, "h_lin");
m.Connect(pumpe, kU); m.Connect(abfluss, kA); m.Connect(kU, l1.In(0)); m.Connect(kA, l1.In(1));
m.Connect(l1, l2.In(0)); m.Connect(kH, l2.In(1)); m.Connect(l2, l3.In(0)); m.Connect(rest, l3.In(1)); m.Connect(l3, hl); m.Connect(hl, kH);
m.Connect(hl, m.Add("ToWorkspace", new { Variable = "hl" }));
void Arbeitspunkt() {
    double w = Math.Sqrt(ap.H), kh = C1 * ap.Outlet / (2 * w);
    kA["K"] = C1 * w; kH["K"] = kh;
    rest["Wert"] = -C2 * ap.Pump + C1 * w * ap.Outlet + kh * ap.H;
}
Arbeitspunkt();
var sim = Start(m);
double t0 = 0;
void Neu(double start) { h["Startwert"] = start; hl["Startwert"] = start; t0 += sim.Time; sim.Restart(); }

const string Wasser = "#8cc9ea", Tinte = "#1d252c", Grau = "#5f6b76";
Scene(new {
    width = 220, height = 300, background = "white",
    objects = new object[] {
        new { type = "rect", x = 70, y = "230 - 180*h/0.16", w = 90, h = "180*h/0.16", fill = Wasser, stroke = "none" },
        new { type = "rect", visible = "u > 0", x = "110 - u/2", y = 16, w = "1 + u", h = "214 - 180*h/0.16", fill = Wasser, stroke = "none" },
        new { type = "rect", visible = "h > 0.0005", x = "114 - A/2", y = 230, w = "2 + A", h = 62, fill = Wasser, stroke = "none" },
        new { type = "rect", visible = "h >= 0.16 - 1e-6", x = 176, y = 52, w = 7, h = 240, fill = Wasser, stroke = "none" },
        new { type = "poly", points = new[] { new[] { 70, 30 }, new[] { 70, 230 }, new[] { 106, 230 } }, stroke = Tinte, lineWidth = 3 },
        new { type = "poly", points = new[] { new[] { 124, 230 }, new[] { 160, 230 }, new[] { 160, 58 }, new[] { 180, 58 } }, stroke = Tinte, lineWidth = 3 },
        new { type = "poly", points = new[] { new[] { 180, 48 }, new[] { 160, 48 }, new[] { 160, 30 } }, stroke = Tinte, lineWidth = 3 },
        new { type = "text", x = 98, y = 20, text = "Pumpe", size = 13, fill = Grau, align = "right" },
        new { type = "text", x = 98, y = 262, text = "Abfluss", size = 13, fill = Grau, align = "right" },
        new { type = "text", x = 168, y = 40, text = "Überlauf", size = 13, fill = Grau },
    } }).Show(1.2);
var verlauf = Strip("Füllstand in cm", 500, new[] { "Torricelli", "linearisiert" }, new[] { "#0082c8", "#d96a00" }, 0, 18, styles: new[] { "", "dash" });

Button("Arbeitspunkt hier setzen", () => {
    double ruhe = Ruhe(u, A * 1e-6);
    if (ruhe < 0.002 || ruhe >= Voll) return;
    ap = (ruhe, u, A * 1e-6);
    Arbeitspunkt();
    Neu(ruhe);
});
Button("Tank leeren", () => { Neu(0); t0 = 0; verlauf.Clear(); });

// Zeitraffer: 25 s Prozesszeit je Sekunde
Live(dt => {
    pumpe["Wert"] = u.Value; abfluss["Wert"] = A * 1e-6;
    sim.Advance(25 * dt);
    double hh = sim["h"], hh2 = sim["hl"], ruhe = Ruhe(u, A * 1e-6);
    verlauf.Add(t0 + sim.Time, 100 * hh, 100 * hh2);
    Signal("h", hh); Signal("u", u); Signal("A", A);
    Readout("Füllstand", 100 * hh, "cm", 1);
    if (ruhe >= Voll) Readout("Beharrungswert", "läuft über"); else Readout("Beharrungswert", 100 * ruhe, "cm", 1);
    Readout("Arbeitspunkt", $"{ap.Pump:F1} V, {100 * ap.H:F1} cm".Replace('.', ','));
    Readout("Fehler des linearen Modells", 100 * (hh2 - hh), "cm", 1);
});
