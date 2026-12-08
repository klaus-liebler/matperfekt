using System.Globalization;
using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleichsaufgaben zur Systemidentifikation (id.*) und zu butter/filtfilt (sig.*). Die Messdaten erzeugt
/// tests/matlab-vergleich/ident_daten.m einmal in MATLAB; beide Seiten lesen dieselben CSV-Dateien.
/// MATLAB rechnet mit InitialCondition 'zero' wie MatPerfekt. Optimierte Modelle (Armax, Oe, Bj, Tfest, Ssest, Procest)
/// treffen dasselbe Minimum, aber nicht bitgenau: Toleranz 1e-3 bis 1e-2. Standardabweichungen rechnet MatPerfekt mit
/// numerischer Jacobi-Matrix.
/// </summary>
public partial class MatlabVergleichTests
{
    private static readonly Lazy<IdData> IdA = new(() => IdCsv("ident_armax.csv", 1));
    private static readonly Lazy<IdData> IdB = new(() => IdCsv("ident_bj.csv", 1));
    private static readonly Lazy<IdData> IdK = new(() => IdCsv("ident_kont.csv", 0.1));
    private static readonly double[] SpaW = [0.1, 0.5, 1, 2];

    private static IdData IdCsv(string name, double ts)
    {
        var rows = File.ReadAllLines(Path.Combine(Ordner(), name)).Where(l => l.Trim() != "")
            .Select(l => l.Split(',').Select(v => double.Parse(v, CultureInfo.InvariantCulture)).ToArray()).ToArray();
        int c = rows[0].Length;   // u, y oder t, u, y
        return new IdData(rows.Select(r => r[c - 1]).ToArray(), rows.Select(r => r[c - 2]).ToArray(), ts) { Y0 = 0, U0 = 0 };
    }

    private static double[] Cat(params double[][] p) => p.SelectMany(v => v).ToArray();
    private static double[] ParamStd(IdModel m) => m.Parameters.Select(p => p.Std).ToArray();
    private static double[] Bei(double[] v, params int[] einsBasiert) => einsBasiert.Select(i => v[i - 1]).ToArray();

    private static Aufgabe[] IdentAufgaben =>
    [
        new("id.arx.221", () => { var m = Arx(IdA.Value, 2, 2, 1); return Cat(m.A, m.B); }, Tol: 1e-8),
        new("id.arx.221.std", () => ParamStd(Arx(IdA.Value, 2, 2, 1)), Tol: 1e-6),
        new("id.arx.221.fit", () => Arx(IdA.Value, 2, 2, 1).Fit, Tol: 1e-8),
        new("id.arx.221.mse", () => Arx(IdA.Value, 2, 2, 1).Mse, Tol: 1e-8),
        new("id.arx.221.fpe", () => Arx(IdA.Value, 2, 2, 1).Fpe, Tol: 1e-8),
        new("id.arx.221.aic", () => Arx(IdA.Value, 2, 2, 1).Aic, Tol: 1e-8),
        new("id.arx.221.noisevariance", () => Arx(IdA.Value, 2, 2, 1).NoiseVariance, Tol: 1e-8),
        new("id.armax.2221", () => { var m = Armax(IdA.Value, 2, 2, 2, 1); return Cat(m.A, m.B, m.C); }, Tol: 1e-3),
        new("id.armax.2221.std", () => ParamStd(Armax(IdA.Value, 2, 2, 2, 1)), Tol: 2e-2),
        new("id.armax.2221.fit", () => Armax(IdA.Value, 2, 2, 2, 1).Fit, Tol: 1e-4),
        new("id.oe.221", () => { var m = Oe(IdB.Value, 2, 2, 1); return Cat(m.B, m.F); }, Tol: 1e-3),
        new("id.oe.221.fit", () => Oe(IdB.Value, 2, 2, 1).Fit, Tol: 1e-4),
        // bj: MATLAB hört nach höchstens 20 Iterationen auf (bjOptions), MatPerfekt rechnet bis zum Minimum
        new("id.bj.21121", () => { var m = Bj(IdB.Value, 2, 1, 1, 2, 1); return Cat(m.B, m.C, m.D, m.F); }, Tol: 5e-3),
        new("id.bj.21121.mse", () => Bj(IdB.Value, 2, 1, 1, 2, 1).Mse, Tol: 1e-4),
        new("id.impulseest.20", () => Impulseest(IdA.Value, 20, 0).B, Tol: 1e-8),
        // spa: MATLAB legt die Fensterung nicht genau offen; Blackman-Tukey mit Hann-Fenster nach Ljung trifft auf etwa 1 %
        new("id.spa.30", () => Spa(IdA.Value, 30, SpaW).H, Tol: 0.03, Info: true),
        new("id.n4sid.2", () => Freqresp(N4sid(IdA.Value, 2), SpaW), Tol: 0.1, Info: true),
        // Armax: MatPerfekt findet ein etwas kleineres Minimum (Summe der Fehlerquadrate 236,71003 statt 236,71026, MATLAB hört
        // nach 20 Iterationen auf); die Parameter weichen um 3e-4 ab, die Vorhersage 5 Schritte voraus um bis zu 1e-3
        new("id.predict.armax.5", () => Bei(Predict(Armax(IdA.Value, 2, 2, 2, 1), IdA.Value, 5), 10, 50, 100, 500, 1000), Tol: 3e-3),
        new("id.compare.oe", () => Compare(IdB.Value, Oe(IdB.Value, 2, 2, 1))[0], Tol: 1e-4),
        new("id.compare.armax.1", () => Compare(IdA.Value, 1, Armax(IdA.Value, 2, 2, 2, 1))[0], Tol: 1e-4),
        new("id.rarx.221", () => Rarx(IdA.Value, 2, 2, 1).Model.Parameters.Select(p => p.Value).ToArray(), Tol: 1e-8),
        new("id.tfest.kont", () => { var n = Normiert(Tfest(IdK.Value, 2, 0)); return Cat(n.Num, n.Den); }, Tol: 1e-3),
        new("id.ssest.kont.pole", () => Pole(Ssest(IdK.Value, 2).Ss), Art.Menge, Tol: 1e-3),
        new("id.procest.p2u", () => { var p = Procest(IdK.Value, "P2U"); return new[] { p.Kp, p.Tw, p.Zeta }; }, Tol: 1e-3),
        new("id.d2c.zoh", () => { var n = Normiert(D2c(Tf([0.1, 0.05], [1, -1.2, 0.4], 0.1))); return Cat(n.Num, n.Den); }, Tol: 1e-9),
        new("id.d2c.tustin", () => { var n = Normiert(D2c(Tf([0.1, 0.05], [1, -1.2, 0.4], 0.1), "tustin")); return Cat(n.Num, n.Den); }, Tol: 1e-9),
        new("id.d2c.ss", () => { var n = Normiert(D2c(Ss(Mat("0.9 0.1; -0.2 0.7"), Matrix.Column(0, 1), Mat("1 0"), Mat("0"), 0.5))); return Cat(n.Num, n.Den); }, Tol: 1e-9),
        new("sig.butter.4.03", () => { var (b, a) = Butter(4, 0.3); return Cat(b, a); }, Tol: 1e-9),
        new("sig.butter.3.06.high", () => { var (b, a) = Butter(3, 0.6, "high"); return Cat(b, a); }, Tol: 1e-9),
        new("sig.filtfilt", () => Bei(Filtfilt([0.2, 0.3], [1, -0.5], Enumerable.Range(1, 50).Select(k => Math.Sin(k / 3.0) + k / 50.0).ToArray()), 1, 10, 25, 40, 50), Tol: 1e-9),
    ];
}
