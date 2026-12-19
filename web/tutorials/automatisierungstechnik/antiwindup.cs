// Anti-Wind-up an der Stellgrößenbegrenzung: Druckstrecke mit Kompressor 0 … 100 %, erst ein zu hoher, dann ein erreichbarer Sollwert
const double Ende = 160, Danach = 2;
var methode = Choice("Anti-Wind-up", "keines", "Integrator anhalten", "I-Anteil auf 0 … 100 % begrenzen");
var hoch = Slider("Sollwert am Anfang", 3, 7, 6, "bar", 1);
var dauer = Slider("Absenken nach", 20, 100, 60, "s", 0);
var s = Tf("s");

var m = new Model(Ende, 0.02);
var w = m.Add("Step", new { Zeit = 60, Endwert = Danach, Anfangswert = 6 }, "w");
var e = m.Add("Sum", new { Vorzeichen2 = -1 }, "e");
var regler = m.Add("PID", new { Struktur = 1, Kp = 40, Tn = 9, D_aktiv = 0, I_min = 0, I_max = 100, u_min = 0, u_max = 100 }, "PI_Regler");
var kompressor = m.Add("Saturation", new { Min = 0, Max = 100 }, "Kompressor");
var strecke = m.Add(0.05 / ((6 * s + 1) * (2 * s + 1) * (s + 1)), "Druckstrecke");
m.Connect(w, e.In(0)); m.Chain(e, regler, kompressor, strecke.In); m.Connect(strecke.Out, e.In(1));
foreach (var (name, b) in new[] { ("x", strecke.Out), ("u", regler), ("y", kompressor) }) m.Connect(b, m.Add("ToWorkspace", new { Variable = name }));

Interact(() => {
    regler["AntiWindup"] = methode.Index switch { 0 => 0, 1 => 2, _ => 1 };
    w["Anfangswert"] = hoch.Value; w["Zeit"] = dauer.Value;
    var r = Simulate(m).Out;
    var t = r["x"].T; var x = r["x"].Y; var u = r["u"].Y; var y = r["y"].Y;
    Subplot(2, 1, 1);
    XLine(dauer, "absenken");
    Plot(t, t.Map(q => q < dauer ? hoch.Value : Danach), "Sollwert w", "dash", "#4a5560");
    Plot(t, x, "Druck x", null, "#0082c8");
    Title("Druck in bar"); Axis(0, Ende, 0, 7.5);
    Subplot(2, 1, 2);
    Band(0, 100, "#e9f4ea"); XLine(dauer, null);
    Plot(t, u, "Reglerausgang", null, "#12946a", 1.5);
    Plot(t, y, "Kompressor", null, "#d96a00", 2.5);
    Title("Stellgröße in %"); XLabel("t in s"); Axis(0, Ende, -50, Math.Max(250, u.Max() * 1.05));
    int ab = Array.FindIndex(t, q => q >= dauer), weg = Array.FindIndex(y, ab, q => q < 99.9);
    int aus = Array.FindLastIndex(x, q => Math.Abs(q - Danach) > 0.1) + 1;
    double spaet = weg < 0 ? Ende - dauer : t[weg] - dauer;
    Readout("Größter Reglerausgang", u.Max(), "%", 0, u.Max() < 300);
    Readout("Kompressor reagiert nach", spaet, "s", 1, spaet < 1);
    if (aus < t.Length) Readout("Neuer Sollwert erreicht nach", t[aus] - dauer, "s", 0); else Readout("Neuer Sollwert erreicht nach", "noch nicht erreicht", false);
    Readout("Höchster Druck", x.Max(), "bar", 1);
});
