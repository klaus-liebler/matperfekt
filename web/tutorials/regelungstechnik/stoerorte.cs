// Wo greift die Störung an? Reglereingang, Versorgung, Last oder Sensor: dieselbe Störung wirkt ganz verschieden.
using static MatPerfekt.Scripting.Sketch;
var orte = new Dictionary<string, (string Name, int X, string Text)> {
    ["Reglereingang"] = ("z_R", 105, "Verhält sich wie ein falscher Sollwert. x folgt ihr."),
    ["Versorgung"] = ("z_V", 270, "Wirkt vor der Strecke, etwa eine schwankende Vorlauftemperatur."),
    ["Last"] = ("z_L", 455, "Wirkt direkt auf die Regelgröße, etwa ein Zug am Fenster."),
    ["Sensor"] = ("z_F", 0, "Der Regler glaubt dem Messfehler. x läuft in die Gegenrichtung."),
};
const string Z = "#8a4fc7";
var objekte = new List<object> {
    Arrow(10, 70, 49, 70), Arrow(71, 70, 94, 70), Arrow(116, 70, 150, 70), Arrow(225, 70, 259, 70), Arrow(281, 70, 325, 70), Arrow(415, 70, 444, 70), Arrow(466, 70, 600, 70),
    Arrow(530, 70, 530, 155, 311, 155), Arrow(289, 155, 60, 155, 60, 81),
    Block(150, 47, "Regler", 75), Block(325, 47, "Strecke"), Junction(60, 70, true), Junction(105, 70), Junction(270, 70), Junction(455, 70), Junction(300, 155),
    Label(20, 60, "w"), Label(585, 60, "x"),
};
foreach (var (ort, (name, x, _)) in orte)
    objekte.Add(When($"ort == '{ort}'", x > 0
        ? new object[] { Arrow(Z, x, 12, x, 59), Label(x + 18, 24, name, Z, 17) }
        : new object[] { Arrow(Z, 300, 187, 300, 166), Label(322, 186, name, Z, 17) }));
Scene(new { width = 620, height = 195, background = "white", objects = objekte }).Show(0.7);

var ortWahl = Choice("Angriffsort", orte.Keys.ToArray(), "Versorgung");
var KR = Slider("K_PR", 0.2, 8, 2, "", 1);
var mitI = Toggle("I-Anteil", true);
var t = Linspace(0, 30, 1200);

Interact(() => {
    var R = PidTf(KR, mitI ? 4 : double.PositiveInfinity);
    var S = Lag(1, 3, 1);
    var fuehr = Feedback(R * S, 1);
    Tf g = ortWahl.Value switch {
        "Reglereingang" => fuehr,
        "Versorgung" => Feedback(S, R),
        "Last" => Feedback((Tf)1, R * S),
        _ => -fuehr,
    };
    var x = StepResponse(g, t).Y;
    Plot(t, x, null, null, "#0082c8");
    Title("Regelgröße x nach einem Störsprung um 1"); XLabel("t in s"); Axis(0, 30, -1.6, 1.6);
    Readout(orte[ortWahl].Text, $"x am Ende: {x[^1]:F2}".Replace('.', ',').Replace('-', '−'));
    Signal("ort", ortWahl);
});
