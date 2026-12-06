// Der PID-Regler allein: Antwort auf einen Sprung oder eine Rampe der Regeldifferenz, zerlegt in P-, I- und D-Anteil.
var art = Choice("Regeldifferenz", "Sprung", "Rampe");
var KR = Slider("K_PR", 0.2, 4, 1, "", 1);
var TN = Slider("Nachstellzeit T_N", 0.5, 8, 3, "s", 1);
var TV = Slider("Vorhaltzeit T_V", 0.1, 4, 1, "s", 1);
var mitI = Toggle("I-Anteil", true);
var mitD = Toggle("D-Anteil");
var t = Linspace(-8, 8, 8001);

Interact(() => {
    TN.Enabled = mitI;
    TV.Enabled = mitD;
    bool sprung = art == "Sprung";
    var e = t.Map(s => s < -1e-9 ? 0 : sprung ? 1 : 0.5 * s);
    // die drei Anteile als eigene Übertragungsglieder: P = K_PR·e, I = K_PR/(T_N·s)·e, D = K_PR·T_V·s/(T_1·s + 1)·e mit T_1 = 0,02·T_V
    var s = Tf("s");
    var p = e.Map(q => KR * q);
    var i = mitI ? LsimResponse(KR.Value / (TN.Value * s), e, t).Y : new double[t.Length];
    var d = mitD ? LsimResponse(KR * TV.Value * s / (0.02 * TV.Value * s + 1), e, t).Y : new double[t.Length];
    var y = p.Select((q, k) => q + i[k] + d[k]).ToArray();
    Subplot(2, 1, 1);
    Plot(t, e, null, null, "#12946a");
    Title("Regeldifferenz e"); Axis(-8, 8, -0.2, sprung ? 1.4 : 4.2);
    Subplot(2, 1, 2);
    Plot(t, y, "y", null, "#d96a00", 3);
    Plot(t, p, "P-Anteil", null, "#0082c8", 1.5);
    if (mitI) Plot(t, i, "I-Anteil", null, "#12946a", 1.5);
    if (mitD) Plot(t, d, "D-Anteil", null, "#8a4fc7", 1.5);
    if (sprung && mitI && !mitD) Plot(new[] { -TN.Value, 0 }, new[] { 0, KR.Value }, null, "dash", "#5f6b76");
    if (!sprung && mitD && !mitI) Plot(new[] { -TV.Value, 0 }, new[] { 0, KR * 0.5 * TV }, null, "dash", "#5f6b76");
    Title("Stellgröße y"); XLabel("t in s"); Axis(-8, 8, -0.5, sprung ? 6 : 10);
    Readout("Reglertyp", $"P{(mitI ? "I" : "")}{(mitD ? "D" : "")}");
});
