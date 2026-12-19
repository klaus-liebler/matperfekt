// Totzeit am Förderband: Der Schieber dosiert am Anfang, die Waage misst am Ende.
var menge = Slider("Schieber", 0, 100, 40, "%", 0);
var laenge = Slider("Bandlänge", 0.5, 2, 1.5, "m", 1);
var v = Slider("Bandgeschwindigkeit", 0.1, 1, 0.3, "m/s", 2);

var m = new Model(double.PositiveInfinity, 0.02);
var schieber = m.Add("Constant", new { Wert = 0 }, "Schieber");
var band = m.Add("TransportDelay", new { Totzeit = 5 }, "Band");
m.Chain(schieber, band, m.Add("ToWorkspace", new { Variable = "waage" }));
Show(m);
var sim = Start(m);

// Material auf dem Band: 48 Abschnitte, jeder zeigt, was vor x/v Sekunden dosiert wurde
const int Teile = 48;
const double X0 = 110, B = 580;
var objekte = new List<object> {
    new { type = "rect", x = 100, y = 150, w = 600, h = 14, r = 7, fill = "#5f6b76", stroke = "#1d252c" },
    new { type = "circle", x = 108, y = 157, r = 13, fill = "#dde3e8", stroke = "#1d252c" },
    new { type = "circle", x = 692, y = 157, r = 13, fill = "#dde3e8", stroke = "#1d252c" },
    new { type = "path", d = "M84 20 L156 20 L130 70 L110 70 Z", fill = "#f3f6f8", stroke = "#1d252c", lineWidth = 2 },
    new { type = "rect", visible = "u > 0.5", x = "120 - u/12", y = 70, w = "u/6", h = 80, fill = "#d9a441", stroke = "none" },
    new { type = "text", x = 170, y = 40, text = "Schieber {u:0} %", size = 15, fill = "#d96a00" },
    new { type = "rect", x = 655, y = 176, w = 70, h = 34, r = 4, fill = "white", stroke = "#0082c8", lineWidth = 2 },
    new { type = "text", x = 690, y = 193, text = "{waage:0} %", size = 16, bold = true, fill = "#0082c8", align = "center", middle = true },
    new { type = "text", x = 645, y = 198, text = "Waage", size = 15, fill = "#0082c8", align = "right" },
    new { type = "arrow", x1 = 200, y1 = 190, x2 = 575, y2 = 190, stroke = "#8b969e" },
    new { type = "text", x = 400, y = 212, text = "{l:1} m bei {v:2} m/s", size = 14, fill = "#5f6b76", align = "center" },
};
for (int i = 0; i < Teile; i++)
    objekte.Add(new { type = "rect", visible = $"s{i} > 0.5", x = X0 + i * B / Teile, y = $"150 - 0.6*s{i}", w = B / Teile + 0.6, h = $"0.6*s{i}", fill = "#d9a441", stroke = "none" });
Scene(new { width = 800, height = 225, background = "white", objects = objekte }).Show(1.2);
var strip = Strip("Schieber und Waage in %", 20, new[] { "Schieber", "Waage" }, new[] { "#d96a00", "#0082c8" }, 0, 105);

var verlauf = new List<(double T, double U)>();
double stoss = 0;
Button("Ein Stoß Material", () => stoss = 0.5);
Button("Band leeren", () => { sim.Restart(); verlauf.Clear(); strip.Clear(); stoss = 0; });

Live(dt => {
    double u = stoss > 0 ? 100 : menge.Value, Tt = laenge / v;
    stoss -= dt;
    schieber["Wert"] = u; band["Totzeit"] = Tt;
    sim.Advance(dt);
    double t = sim.Time, waage = sim["waage"];
    verlauf.Add((t, u));
    while (verlauf.Count > 2 && verlauf[1].T < t - Tt - 1) verlauf.RemoveAt(0);
    double Damals(double q) { for (int i = verlauf.Count - 1; i >= 0; i--) if (verlauf[i].T <= q) return verlauf[i].U; return 0; }
    for (int i = 0; i < Teile; i++) Signal("s" + i, Damals(t - (i + 0.5) / Teile * Tt));
    strip.Add(t, u, waage);
    Signal("u", u); Signal("waage", waage); Signal("l", laenge); Signal("v", v);
    Readout("Totzeit T_t", Tt, "s", 1);
    Readout("Schieber", u, "%", 0);
    Readout("Waage", waage, "%", 0);
});
