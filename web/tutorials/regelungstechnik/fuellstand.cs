// Füllstandsstrecke mit Torricelli: nichtlineares Modell und um den Arbeitspunkt linearisiertes Modell nebeneinander.
const double Voll = 0.16;
var tank = new Tank();
var u = Slider("Pumpenspannung u_p", 0, 9, 4, "V", 1);
var A = Slider("Abflussquerschnitt", 2, 12, 6, "mm²", 1);
double t = 0, h = 0, hl = 0;
(double H, double Pump, double Outlet) ap = (tank.SteadyLevel(4, 6e-6), 4, 6e-6);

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
    double ruhe = tank.SteadyLevel(u, A * 1e-6);
    if (ruhe < 0.002 || ruhe >= Voll) return;
    ap = (ruhe, u, A * 1e-6);
    h = hl = ruhe;
});
Button("Tank leeren", () => { t = h = hl = 0; verlauf.Clear(); });

Live(dt => {
    double ab = A * 1e-6;
    for (int i = 0; i < 10; i++) {
        h = Math.Clamp(h + 2.5 * dt * tank.Rate(h, u, ab), 0, Voll);
        hl = Math.Clamp(hl + 2.5 * dt * tank.LinearRate(hl, u, ab, ap.H, ap.Pump, ap.Outlet), 0, Voll);
    }
    t += 25 * dt;
    verlauf.Add(t, 100 * h, 100 * hl);
    double ruhe = tank.SteadyLevel(u, ab);
    Signal("h", h); Signal("u", u); Signal("A", A);
    Readout("Füllstand", 100 * h, "cm", 1);
    if (ruhe >= Voll) Readout("Beharrungswert", "läuft über"); else Readout("Beharrungswert", 100 * ruhe, "cm", 1);
    Readout("Arbeitspunkt", $"{ap.Pump:F1} V, {100 * ap.H:F1} cm".Replace('.', ','));
    Readout("Fehler des linearen Modells", 100 * (hl - h), "cm", 1);
});
