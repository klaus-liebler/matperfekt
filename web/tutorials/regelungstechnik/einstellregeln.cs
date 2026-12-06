// Einstellregeln im Vergleich: zwei Regeln an derselben Strecke (P-T3 mit Totzeit), Führungssprung und Störung.
string Beschreibe(Tuning r) => $"K_PR = {Fmt(r.KP, 2)}{(double.IsFinite(r.TN) ? $", T_N = {Fmt(r.TN, 1)} s" : "")}{(r.TV > 0 ? $", T_V = {Fmt(r.TV, 1)} s" : "")}";
string Art(Tuning r) => r.TV > 0 ? "PID" : double.IsFinite(r.TN) ? "PI" : "P";
string Fmt(double v, int n) => v.ToString("F" + n).Replace('.', ',');
string[] Regeln = { "Ziegler-Nichols", "Chien, Hrones, Reswick", "Samal", "T-Summe normal", "T-Summe schnell" };
const double Ende = 160;
double[] zk = { 8, 2, 1 };
var ra = Choice("Regel A", Regeln, "Ziegler-Nichols");
var rb = Choice("Regel B", Regeln, "T-Summe normal");
var typ = Choice("Reglertyp", new[] { "P", "PI", "PID" }, "PI");
var tot = Slider("Totzeit der Strecke", 0, 8, 1, "s", 1);
var ziel = Choice("Ziel (CHR, Samal)", "Führung", "Störung");
var ueber = Choice("Verlauf (CHR, Samal)", "aperiodisch", "20 % Überschwingen");
var t = Linspace(0, Ende, 8001);
var tangente = InflectionTangent(t, StepResponse(Lag(1, zk), t).Y, 0, 1);

Interact(() => {
    double TE = tangente.TE + tot, TB = tangente.TB, summe = zk.Sum() + tot;
    bool ue20 = ueber != "aperiodisch", fuehrung = ziel == "Führung";
    ziel.Enabled = ueber.Enabled = new[] { ra.Value, rb.Value }.Any(r => r == Regeln[1] || r == Regeln[2]);
    (double[] X, double[] Y, Tuning R, string Ts) Lauf(string name) {
        var r = name switch {
            "Ziegler-Nichols" => ZieglerNicholsStep(typ, 1, TE, TB),
            "Chien, Hrones, Reswick" => ChienHronesReswick(typ, 1, TE, TB, ue20, fuehrung),
            "Samal" => Samal(typ, 1, TE, TB, ue20, fuehrung),
            "T-Summe normal" => TSum(typ, 1, summe),
            _ => TSum(typ, 1, summe, true),
        };
        var res = SimulateLoop(Lag(1, zk), r.Controller(), t, _ => 1, inputDisturbance: s => s >= Ende / 2 ? -0.5 : 0, deadTime: tot);
        double ts = ControlQuality(t[..4000], res.X[..4000], 1, 0, 0.05).SettlingTime;
        return (res.X, res.Y, r, double.IsNaN(ts) ? "nicht ausgeregelt" : $"nach {ts:F0} s ausgeregelt");
    }
    var A = Lauf(ra); var B = Lauf(rb);
    Subplot(2, 1, 1);
    YLine(1);
    Plot(t, A.X, $"A: {ra}", null, "#0082c8");
    Plot(t, B.X, $"B: {rb}", null, "#d96a00");
    Title("Regelgröße x"); Axis(0, Ende, -0.1, 2);
    Subplot(2, 1, 2);
    Plot(t, A.Y, $"A: {ra}", null, "#0082c8");
    Plot(t, B.Y, $"B: {rb}", null, "#d96a00");
    Title("Stellgröße y"); XLabel("t in s"); Axis(0, Ende, -1, 8);
    double S = TE / TB;
    Readout("Schwierigkeitsgrad T_E/T_B", $"{Fmt(S, 2)}, {(S < 0.1 ? "gut" : S < 0.3 ? "mäßig" : "schwer")}");
    Readout($"Regel A ({Art(A.R)}), {A.Ts}", Beschreibe(A.R));
    Readout($"Regel B ({Art(B.R)}), {B.Ts}", Beschreibe(B.R));
});
