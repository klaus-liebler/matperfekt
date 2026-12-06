// Prüfstand: linear und zeitinvariant? Überlagerung, Verstärkung und Verschiebung an verschiedenen Gliedern.
var t = Linspace(0, 12, 1201);
double dt = t[1];
double[] Verschiebe(double[] u, double tv, double anfang = 0) { int n = (int)Math.Round(tv / dt); return u.Select((_, i) => i < n ? anfang : u[i - n]).ToArray(); }
var glieder = new Dictionary<string, Func<double[], double[]>> {
    ["P-T1 (RC-Glied)"] = u => LsimResponse(Tf(new[] { 1.0 }, new[] { 0.8, 1 }), u, t, "foh").Y,
    ["P-Glied, v = 2·u"] = u => u.Map(v => 2 * v),
    ["I-Glied"] = u => LsimResponse(Tf(new[] { 1.0 }, new[] { 1.0, 0 }), u, t, "foh").Y,
    ["Totzeitglied"] = u => Verschiebe(u, 1),
    ["Kennlinie v = 2·u + 1"] = u => u.Map(v => 2 * v + 1),
    ["Quadrat v = u²"] = u => u.Map(v => v * v),
    ["Begrenzung auf ±1"] = u => u.Map(v => Math.Clamp(v, -1, 1)),
    ["Verkalkende Heizung"] = u => u.Select((v, i) => v * Math.Exp(-t[i] / 8)).ToArray(),
};
var glied = Choice("Übertragungsglied", glieder.Keys.ToArray());
var test = Choice("Test", "Überlagerung", "Verstärkung", "Verschiebung");
var h1 = Slider("Sprunghöhe u_1", -2, 2, 0.6, "", 1);
var h2 = Slider("Sprunghöhe u_2", -2, 2, 0.8, "", 1);
var k = Slider("Faktor k", 0.5, 4, 2, "", 1);
var tv = Slider("Verschiebung", 0.5, 5, 2, "s", 1);

Interact(() => {
    h2.Enabled = test == "Überlagerung";
    k.Enabled = test == "Verstärkung";
    tv.Enabled = test == "Verschiebung";
    var f = glieder[glied];
    var u1 = t.Map(s => s >= 1 ? h1 : 0);
    double[] u2, ist, soll;
    string[] namen;
    if (test == "Überlagerung") {
        u2 = t.Map(s => s >= 4 && s < 8 ? h2 : 0);
        double[] a = f(u1), c = f(u2);
        ist = f(Map(u1, u2, (x, y) => x + y));
        soll = Map(a, c, (x, y) => x + y);
        namen = new[] { "u_2", "Antwort auf u_1 + u_2", "Summe der Antworten" };
    } else if (test == "Verstärkung") {
        u2 = u1.Map(v => k * v);
        ist = f(u2);
        soll = f(u1).Map(v => k * v);
        namen = new[] { "k·u_1", "Antwort auf k·u_1", "k-fache Antwort auf u_1" };
    } else {
        u2 = Verschiebe(u1, tv);
        ist = f(u2);
        var a = f(u1);
        soll = Verschiebe(a, tv, a[0]);
        namen = new[] { "verschobenes u_1", "Antwort darauf", "verschobene Antwort auf u_1" };
    }
    double abw = ist.Select((v, i) => Math.Abs(v - soll[i])).Max();
    bool ok = abw < 1e-6;
    Subplot(2, 1, 1);
    Plot(t, u1, "u_1", null, "#0082c8");
    Plot(t, u2, namen[0], null, "#d96a00");
    Title("Eingang");
    Subplot(2, 1, 2);
    Plot(t, soll, namen[2], null, "#9ccbe6", 7);
    Plot(t, ist, namen[1], null, "#1d252c", 1.8);
    Title("Ausgang"); XLabel("t in s");
    Readout($"{test}sprinzip", ok ? "erfüllt" : "verletzt", ok);
    Readout("Größte Abweichung", ok ? 0 : abw, "", 2);
});
