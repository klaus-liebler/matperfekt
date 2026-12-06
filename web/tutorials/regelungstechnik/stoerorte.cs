// Wo greift die Störung an? Reglereingang, Versorgung, Last oder Sensor: dieselbe Störung wirkt ganz verschieden.
var orte = new Dictionary<string, (string Id, string Text)> {
    ["Reglereingang"] = ("z_R", "Verhält sich wie ein falscher Sollwert. x folgt ihr."),
    ["Versorgung"] = ("z_V", "Wirkt vor der Strecke, etwa eine schwankende Vorlauftemperatur."),
    ["Last"] = ("z_L", "Wirkt direkt auf die Regelgröße, etwa ein Zug am Fenster."),
    ["Sensor"] = ("z_F", "Der Regler glaubt dem Messfehler. x läuft in die Gegenrichtung."),
};
// Der Regelkreis als Modell: an jedem der vier Orte steht ein Sprungblock, nur der gewählte springt auf 1.
var s = Tf("s");
var m = new Model(30, 0.02);
BlockRef Bei(BlockRef b, double x, double y) { b.X = x; b.Y = y; return b; }
var w = Bei(m.Add("Constant", new { Wert = 0 }, "w"), 20, 100);
var e = Bei(m.Add("Sum", new { Vorzeichen2 = -1 }, "e"), 110, 100);
var eR = Bei(m.Add("Sum", new { Vorzeichen2 = 1 }, "Summe_R"), 190, 100);
var regler = Bei(m.Add("PID", new { Struktur = 1, Kp = 2, Tn = 4, D_aktiv = 0 }, "Regler"), 270, 100);
var sV = Bei(m.Add("Sum", new { Vorzeichen2 = 1 }, "Summe_V"), 400, 100);
var strecke = m.Add(1 / ((3 * s + 1) * (s + 1)), "Strecke"); Bei(strecke.In, 480, 100);
var sL = Bei(m.Add("Sum", new { Vorzeichen2 = 1 }, "Summe_L"), 630, 100);
var x = Bei(m.Add("ToWorkspace", new { Variable = "x" }, "x"), 740, 100);
var sF = Bei(m.Add("Sum", new { Vorzeichen2 = 1 }, "Summe_F"), 400, 230);
var stoerung = new Dictionary<string, BlockRef>();
foreach (var (ort, (id, _)) in orte) stoerung[ort] = m.Add("Step", new { Zeit = 0, Endwert = 0 }, id);
Bei(stoerung["Reglereingang"], 110, 10); Bei(stoerung["Versorgung"], 320, 10); Bei(stoerung["Last"], 550, 10); Bei(stoerung["Sensor"], 300, 300);
m.Connect(w, e.In(0)); m.Connect(e, eR.In(0)); m.Connect(stoerung["Reglereingang"], eR.In(1)); m.Connect(eR, regler);
m.Connect(regler, sV.In(0)); m.Connect(stoerung["Versorgung"], sV.In(1)); m.Connect(sV, strecke.In);
m.Connect(strecke.Out, sL.In(0)); m.Connect(stoerung["Last"], sL.In(1)); m.Connect(sL, x);
m.Connect(sL, sF.In(0)); m.Connect(stoerung["Sensor"], sF.In(1)); m.Connect(sF, e.In(1));
Show(m);

var ortWahl = Choice("Angriffsort", orte.Keys.ToArray(), "Versorgung");
var KR = Slider("K_PR", 0.2, 8, 2, "", 1);
var mitI = Toggle("I-Anteil", true);

Interact(() => {
    regler["Kp"] = KR.Value; regler["I_aktiv"] = mitI.Value;
    foreach (var (ort, b) in stoerung) b["Endwert"] = ort == ortWahl ? 1 : 0;
    var r = Simulate(m).Out["x"];
    Plot(r.T, r.Y, null, null, "#0082c8");
    Title("Regelgröße x nach einem Störsprung um 1"); XLabel("t in s"); Axis(0, 30, -1.6, 1.6);
    Readout(orte[ortWahl].Text, $"x am Ende: {r.Y[^1]:F2}".Replace('.', ',').Replace('-', '−'));
});
