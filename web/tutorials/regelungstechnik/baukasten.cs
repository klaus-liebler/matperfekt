// Baukasten der Übertragungsglieder: Glied und Eingangssignal wählen, nur die wirksamen Parameter sind bedienbar.
var glieder = new Dictionary<string, (string Dgl, string G, string Beispiel, string Parameter)> {
    ["P"] = ("v = K·u", "K", "Kettengetriebe am Fahrrad, Drosselventil, Spannungsteiler", "K"),
    ["I"] = ("v = K·∫u dt", "K / s", "Bierglas am Zapfhahn, Badewanne", "K"),
    ["D"] = ("v = K·u′", "K·s", "Strom in einen idealen Kondensator (Gedankenmodell)", "K"),
    ["Totzeit"] = ("v(t) = K·u(t − T_t)", "K·e^(−s·T_t)", "Förderband, langes Rohr", "K Tt"),
    ["D-T1"] = ("T·v′ + v = K·u′", "K·s / (T·s + 1)", "Kondensator mit Widerstand", "K T"),
    ["P-T1"] = ("T·v′ + v = K·u", "K / (T·s + 1)", "RC-Glied, Rührkessel, Druckbehälter, Feder mit Dämpfer", "K T"),
    ["P-T2"] = ("T²·v″ + 2dT·v′ + v = K·u", "K / (T²s² + 2dT·s + 1)", "Heizkörper mit Raum, Feder-Masse-Dämpfer", "K T d"),
    ["P-Tn"] = ("n gleiche P-T1 in Reihe", "K / (T·s + 1)ⁿ", "Strecken mit mehreren Speichern", "K T n"),
};
var glied = Choice("Glied", glieder.Keys.ToArray(), "P-T1");
var sig = Choice("Eingang", "Sprung", "Impuls", "Rampe", "Sinus");
var K = Slider("Beiwert K", 0.1, 3, 1);
var T = Slider("Zeitkonstante T", 0.1, 3, 1, "s");
var d = Slider("Dämpfung d", 0, 2, 0.5);
var n = Slider("Ordnung n", 1, 10, 3, "", 0);
var Tt = Slider("Totzeit T_t", 0, 4, 1.5, "s");
var f = Slider("Kreisfrequenz des Sinus", 0.5, 8, 2, "1/s", 1);
var t = Linspace(-1, 12, 2601);
double dt = t[1] - t[0];

Interact(() => {
    string art = glied;
    var (dgl, G, beispiel, parameter) = glieder[art];
    var wirkt = parameter.Split(' ');
    foreach (var (name, s) in new[] { ("K", K), ("T", T), ("d", d), ("n", n), ("Tt", Tt) }) s.Enabled = wirkt.Contains(name);
    f.Enabled = sig == "Sinus";
    var u = t.Map(s => s < -1e-9 ? 0 : sig == "Sprung" ? 1 : sig == "Impuls" ? (s < 0.1 - 1e-9 ? 10 : 0) : sig == "Rampe" ? 0.3 * s : Math.Sin(f * s));
    double k = K, Z = T;
    double[] MitG(Tf g) => LsimResponse(g, u, t, "foh").Y;
    double summe = 0;
    double[] v = art switch {
        "P" => u.Map(q => k * q),
        "I" => u.Select((q, i) => summe += i > 0 ? k * (q + u[i - 1]) * dt / 2 : 0).ToArray(),
        "D" => u.Select((q, i) => i > 0 ? k * (q - u[i - 1]) / dt : 0).ToArray(),
        "Totzeit" => t.Map(s => s - Tt < -1 ? 0 : k * Interp1(t, u, s - Tt)),
        "D-T1" => MitG(Tf(new[] { k, 0 }, new[] { Z, 1 })),
        "P-T1" => MitG(Tf(new[] { k }, new[] { Z, 1 })),
        "P-T2" => MitG(Tf(new[] { k }, new[] { Z * Z, 2 * d * Z, 1 })),
        _ => MitG(k * Enumerable.Repeat(Tf(new[] { 1.0 }, new[] { Z, 1 }), (int)n.Value).Aggregate((a, b) => a * b)),
    };
    bool nadel = art == "D" && (sig == "Sprung" || sig == "Impuls");
    bool marken = art == "P-T1" && sig == "Sprung";
    Subplot(2, 1, 1);
    Plot(t, u, null, null, "#d96a00");
    Title("Eingang u"); Axis(-1, 12);
    Subplot(2, 1, 2);
    Plot(t, v, "v", null, "#0082c8");
    if (marken) {
        Plot(new[] { 0, Z, 12 }, new[] { 0, k, k }, null, "dash", "#5f6b76", 1.3);
        foreach (var (q, text) in new[] { (1.0, "63 %"), (3.0, "95 %") })
            if (q * Z < 12) Point(q * Z, k * (1 - Math.Exp(-q)), text, "#0082c8");
    }
    Title($"Ausgang v ({art}){(nadel ? ": unendlich hoch, unendlich schmal" : "")}"); XLabel("t in s");
    if (nadel) Axis(-1, 12, sig == "Impuls" ? -1.2 : -0.2, 1.2); else Axis(-1, 12);
    Readout("Gleichung", dgl);
    Readout("G(s)", G);
    Readout("Beispiele", beispiel);
});
