// Fliehkraftpendel: Ab einer Drehzahl hebt sich die Kugel ab und pendelt sich auf einen Winkel ein.
var om = Slider("Drehzahl ω", 0, 16, 8, "1/s", 1);
var l = Slider("Pendellänge l", 0.1, 0.5, 0.3, "m");
var d = Slider("Reibung", 0, 6, 1.2, "1/s", 1);
double t = 0, phi = 0.05, dphi = 0, dreh = 0;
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
    for (int i = 0; i < 20; i++) {
        dphi += dt / 20 * GovernorAcceleration(phi, dphi, om, l, d);
        phi += dt / 20 * dphi;
    }
    if (Math.Abs(phi) < 0.002) phi = 0.002; // winzige Auslenkung, sonst bleibt die Kugel ewig hängen
    t += dt;
    dreh += Grad(om * dt);
    double ruhe = om * om * l > Tank.Gravity ? Grad(Math.Acos(Tank.Gravity / (om * om * l))) : 0;
    verlauf.Add(t, ruhe, Math.Abs(Grad(phi)));
    Signal("phi", phi); Signal("dreh", dreh % 360); Signal("l", l);
    Readout("Winkel φ", Math.Abs(Grad(phi)), "°", 0);
    Readout("Gleichgewicht", ruhe, "°", 0);
    Readout("Kugel hebt sich ab", Math.Sqrt(Tank.Gravity / l), "1/s", 1);
});
