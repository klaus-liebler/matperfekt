// Was rechnet die Laplace-Transformation? Fläche unter f(t)·e^(−st) ergibt F(s). Den Punkt auf F(s) ziehen.
var f = new Dictionary<string, (Func<double, double> Zeit, Func<double, double> Bild, string Formel)> {
    ["Sprung"] = (_ => 1, s => 1 / s, "1 / s"),
    ["Rampe"] = (t => t, s => 1 / (s * s), "1 / s²"),
    ["e-Funktion"] = (t => Math.Exp(-t), s => 1 / (s + 1), "1 / (s + 1)"),
    ["Sinus"] = (Math.Sin, s => 1 / (s * s + 1), "1 / (s² + 1)"),
};
var art = Choice("Zeitfunktion f(t)", f.Keys.ToArray());
var s = Slider("s", 0.3, 3, 1, "1/s");
var griff = Handle("s-Punkt", s, 1, "#d96a00");
(griff.XMin, griff.XMax) = (0.3, 3);
double zuletzt = griff.X;
var t = Linspace(0, 12, 600);
var sx = Linspace(0.3, 3, 200);

Interact(() => {
    if (griff.X != zuletzt) s.Value = Math.Round(griff.X, 2);   // gezogen: Regler folgt
    var (zeit, bild, formel) = f[art];
    (griff.X, griff.Y) = (s, bild(s));
    zuletzt = griff.X;
    var p = t.Map(q => zeit(q) * Math.Exp(-s * q));
    Subplot(1, 2, 1);
    Fill(t, 0, p, "#fbe3cd");
    Plot(t, t.Map(zeit), "f(t)", null, "#0082c8");
    Plot(t, t.Map(q => Math.Exp(-s * q)), "Gewicht", "dash", "#5f6b76");
    Plot(t, p, "Produkt", null, "#d96a00");
    Title("Zeitbereich"); XLabel("t in s");
    Axis(0, 12, art == "Sinus" ? -1.1 : 0, art == "Sinus" ? 1.1 : art == "Rampe" ? 4 : 1.1);
    Subplot(1, 2, 2);
    Plot(sx, sx.Map(bild), "F(s)", null, "#d96a00");
    Draw(griff);
    Title("Bildfunktion F(s)"); XLabel("s in 1/s"); Axis(0, 3.1, 0, bild(0.3) * 1.05);
    Readout("Bildfunktion F(s)", formel);
    Readout("Fläche unter dem Produkt", bild(s), "", 3);
});
