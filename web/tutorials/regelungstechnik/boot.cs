// Steuern oder regeln? Segelboot mit Seitenwind; der Autopilot regelt Kurs und Abstand zur Sollroute (Kaskade).
var modus = Choice("Am Ruder", "Steuerung: Ruder steht fest", "Regelung: Autopilot", "Sie selbst");
var wind = Slider("Seitenwind", -10, 10, 0, "m/s", 1);
var hand = Slider("Ihr Ruder", -30, 30, 0, "°", 0);

double t = 0, psi = 0, soll = 0, rate = 0, x = 0, y = 0, ruder = 0, summe = 0, kamera = 0;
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
    t = psi = soll = rate = x = y = ruder = summe = kamera = 0;
    neu++;
    verlauf.Clear();
});

Live(dt => {
    hand.Enabled = modus == "Sie selbst";
    double ziel = modus == "Sie selbst" ? hand : 0;
    soll = 0;
    if (modus.Value.StartsWith("Regelung")) {
        // Kaskade: Aus Abstand und Quergeschwindigkeit folgt ein Sollkurs zurück zur Route, der PID-Kursregler fährt ihn an
        double quer = 60 * Sind(psi) / 10;
        soll = Math.Clamp(-3 * (y / 10) - 4 * quer, -30, 30);
        double e = soll - psi;
        summe = Math.Clamp(summe + 0.35 * e * dt, -25, 25);
        ziel = 1.2 * e + summe - 1.5 * rate;
    } else summe = 0;
    ruder += (Math.Clamp(ziel, -30, 30) - ruder) * Math.Min(1, 5 * dt);
    double boee = wind * (1 + 0.25 * Math.Sin(1.7 * t));
    rate += (0.9 * ruder + 1.6 * boee - rate) / 1.2 * dt;
    psi = Math.Clamp(psi + rate * dt, -85, 85);
    x += 60 * Cosd(psi) * dt;
    y += 60 * Sind(psi) * dt;
    t += dt;
    kamera = y - Math.Clamp(y, -Rand, Rand);
    verlauf.Add(t, soll, psi, ruder);
    foreach (var (n, v) in new[] { ("x", x), ("y", y), ("psi", psi), ("ruder", ruder), ("wind", wind.Value), ("kamera", kamera), ("neu", (double)neu) }) Signal(n, v);
    Readout("Kurs", psi, "°", 0);
    Readout("Ruder", ruder, "°", 0);
    Readout("Abstand zur Sollroute", Math.Abs(y) / 10, "m", 1);
});

static double Sind(double grad) => Math.Sin(grad * Math.PI / 180);
static double Cosd(double grad) => Math.Cos(grad * Math.PI / 180);
