// Mehrkörpersysteme (Simulation/Multibody.cs) gegen Lösungen von Hand: Pendel (Periode), Doppelpendel (Lagrange-Gleichungen,
// eigens integriert), Kegelpendel (3D, Kreiselkräfte), Feder-Masse im Schubgelenk, Antriebsmoment, äußere Kraft, Lagesensor,
// Fehler bei Schleifen und fehlender Welt.
using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

public class MultibodyTests
{
    private sealed class M
    {
        public readonly List<SimBlockInstance> Blocks = new();
        public readonly List<SimLine> Lines = new();
        public M B(string id, string type, Dictionary<string, double>? p = null, Dictionary<string, double[]>? v = null)
        { Blocks.Add(new() { Id = id, Type = type, P = p ?? new(), V = v ?? new() }); return this; }
        public M L(string from, int fp, string to, int tp) { Lines.Add(new() { From = new() { Block = from, Port = fp }, To = new() { Block = to, Port = tp } }); return this; }
        public Simulator Run(double stop, double h, string solver = "rk4")
        {
            var s = new Simulator(new SimModel { StopTime = stop, Step = h, Solver = solver, Blocks = [.. Blocks], Lines = [.. Lines] }, Library.Resolver());
            s.Run();
            return s;
        }
    }
    private static List<double> Y(Simulator s, string id) => s.Result.Recorded.Single(r => r.Id == id).Y;
    private static Dictionary<string, double[]> V(string k, params double[] v) => new() { [k] = v };
    private static Dictionary<string, double> P(params (string, double)[] p) => p.ToDictionary(x => x.Item1, x => x.Item2);

    // Ports: Welt rechts 0; Transform B links 0, F rechts 0; Körper R links 0;
    // Drehgelenk: Eingang 0 Moment, links 1 = B; Ausgänge 0 q, 1 q̇, rechts 2 = F; Sensor: links 0, Ausgänge x, y, z

    /// <summary>Pendel in der x-y-Ebene (Schwerkraft −y), Arm der Länge l nach unten, Punktmasse (kleine Kugel)</summary>
    private static M Pendulum(double l, double q0, double m = 1, double r = 1e-3)
    {
        return new M()
            .B("W", "MbWorld", null, V("Schwerkraft", 0, -9.81, 0))
            .B("G", "MbRevolute", P(("q0", q0)))
            .B("A", "MbTransform", null, V("Verschiebung", 0, -l, 0))
            .B("K", "MbSolid", P(("Form", 2), ("Masse", m)), V("Abmessungen", r, r, r))
            .B("S", "MbSensor")
            .B("q", "ToWorkspace").B("x", "ToWorkspace").B("y", "ToWorkspace")
            .L("W", 0, "G", 1).L("G", 2, "A", 0).L("A", 0, "K", 0).L("A", 0, "S", 0)
            .L("G", 0, "q", 0).L("S", 0, "x", 0).L("S", 1, "y", 0);
    }

    [Fact]
    public void PendelSchwingtMitDerRichtigenPeriode()
    {
        const double l = 0.5, q0 = 0.1, h = 1e-3;
        var s = Pendulum(l, q0).Run(4, h);
        var q = Y(s, "q");
        // Nulldurchgänge von + nach −: Periode; große Amplitude: T₀·(1 + θ₀²/16)
        var cross = new List<double>();
        for (int k = 1; k < q.Count; k++) if (q[k - 1] > 0 && q[k] <= 0) cross.Add((k - 1 + q[k - 1] / (q[k - 1] - q[k])) * h);
        var period = (cross[^1] - cross[0]) / (cross.Count - 1);
        var expected = 2 * Math.PI * Math.Sqrt(l / 9.81) * (1 + q0 * q0 / 16);
        Assert.Equal(expected, period, 4);
        // Lagesensor an der Masse: x = l·sin q, y = −l·cos q
        var x = Y(s, "x"); var y = Y(s, "y");
        for (int k = 0; k < q.Count; k += 250) { Assert.Equal(l * Math.Sin(q[k]), x[k], 9); Assert.Equal(-l * Math.Cos(q[k]), y[k], 9); }
    }

    [Fact]
    public void DoppelpendelWieDieLagrangeGleichungen()
    {
        const double l1 = 1, l2 = 0.7, m1 = 2, m2 = 1, g = 9.81, h = 1e-3, stop = 1.5;
        var m = new M()
            .B("W", "MbWorld", null, V("Schwerkraft", 0, -g, 0))
            .B("G1", "MbRevolute", P(("q0", 1.0)))
            .B("A1", "MbTransform", null, V("Verschiebung", 0, -l1, 0))
            .B("K1", "MbSolid", P(("Form", 2), ("Masse", m1)), V("Abmessungen", 1e-4, 1e-4, 1e-4))
            .B("G2", "MbRevolute", P(("q0", 0.5)))
            .B("A2", "MbTransform", null, V("Verschiebung", 0, -l2, 0))
            .B("K2", "MbSolid", P(("Form", 2), ("Masse", m2)), V("Abmessungen", 1e-4, 1e-4, 1e-4))
            .B("q1", "ToWorkspace").B("q2", "ToWorkspace")
            .L("W", 0, "G1", 1).L("G1", 2, "A1", 0).L("A1", 0, "K1", 0).L("A1", 0, "G2", 1).L("G2", 2, "A2", 0).L("A2", 0, "K2", 0)
            .L("G1", 0, "q1", 0).L("G2", 0, "q2", 0);
        var s = m.Run(stop, h);
        // Bezug: absolute Winkel θ1 = q1, θ2 = q1 + q2, Gleichungen für zwei Punktmassen, RK4 mit derselben Schrittweite
        double[] z = [1.0, 1.5, 0, 0];
        double[] F(double[] u)
        {
            double t1 = u[0], t2 = u[1], w1 = u[2], w2 = u[3], d = 2 * m1 + m2 - m2 * Math.Cos(2 * t1 - 2 * t2);
            var a1 = (-g * (2 * m1 + m2) * Math.Sin(t1) - m2 * g * Math.Sin(t1 - 2 * t2) - 2 * Math.Sin(t1 - t2) * m2 * (w2 * w2 * l2 + w1 * w1 * l1 * Math.Cos(t1 - t2))) / (l1 * d);
            var a2 = 2 * Math.Sin(t1 - t2) * (w1 * w1 * l1 * (m1 + m2) + g * (m1 + m2) * Math.Cos(t1) + w2 * w2 * l2 * m2 * Math.Cos(t1 - t2)) / (l2 * d);
            return [w1, w2, a1, a2];
        }
        double[] Ax(double[] a, double[] b, double f) => a.Select((x, i) => x + f * b[i]).ToArray();
        var q1 = Y(s, "q1"); var q2 = Y(s, "q2");
        for (int k = 0; k < q1.Count - 1; k++)
        {
            Assert.Equal(z[0], q1[k], 1e-6);
            Assert.Equal(z[1] - z[0], q2[k], 1e-6);
            var k1 = F(z); var k2 = F(Ax(z, k1, h / 2)); var k3 = F(Ax(z, k2, h / 2)); var k4 = F(Ax(z, k3, h));
            z = z.Select((x, i) => x + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])).ToArray();
        }
    }

    [Fact]
    public void KegelpendelBleibtAufSeinemKegel()
    {
        // Gelenk 1 dreht um die Senkrechte (z), Gelenk 2 um eine waagrechte Achse; Ω² = g/(l·cos α) hält den Winkel α
        const double l = 0.8, alpha = 0.6, g = 9.81;
        var omega = Math.Sqrt(g / (l * Math.Cos(alpha)));
        var s = new M()
            .B("W", "MbWorld")
            .B("G1", "MbRevolute", P(("qd0", omega)))
            .B("D", "MbTransform", P(("Winkel", 90)), V("Drehachse", 1, 0, 0))
            .B("G2", "MbRevolute", P(("q0", alpha)))
            .B("A", "MbTransform", null, V("Verschiebung", 0, -l, 0))
            .B("K", "MbSolid", P(("Form", 2), ("Masse", 0.3)), V("Abmessungen", 1e-4, 1e-4, 1e-4))
            .B("S", "MbSensor")
            .B("q2", "ToWorkspace").B("w1", "ToWorkspace").B("z", "ToWorkspace")
            .L("W", 0, "G1", 1).L("G1", 2, "D", 0).L("D", 0, "G2", 1).L("G2", 2, "A", 0).L("A", 0, "K", 0).L("A", 0, "S", 0)
            .L("G2", 0, "q2", 0).L("G1", 1, "w1", 0).L("S", 2, "z", 0)
            .Run(2, 1e-3);
        Assert.All(Y(s, "q2"), v => Assert.Equal(alpha, v, 6));
        Assert.All(Y(s, "w1"), v => Assert.Equal(omega, v, 6));
        Assert.All(Y(s, "z"), v => Assert.Equal(-l * Math.Cos(alpha), v, 6));
    }

    [Fact]
    public void FederMasseImSchubgelenkUnterSchwerkraft()
    {
        const double m = 2, k = 200;
        var s = new M()
            .B("W", "MbWorld")
            .B("G", "MbPrismatic", P(("Federsteifigkeit", k)))
            .B("K", "MbSolid", P(("Masse", m)), V("Abmessungen", 0.1, 0.1, 0.1))
            .B("x", "ToWorkspace")
            .L("W", 0, "G", 1).L("G", 2, "K", 0).L("G", 0, "x", 0)
            .Run(1, 1e-3);
        var x = Y(s, "x");
        var w = Math.Sqrt(k / m);
        for (int i = 0; i < x.Count; i += 100) Assert.Equal(-m * 9.81 / k * (1 - Math.Cos(w * i * 1e-3)), x[i], 6);
    }

    [Fact]
    public void MomentBeschleunigtEinenZylinder()
    {
        // Zylinder r = 0,1 m, 4 kg: J = m·r²/2 = 0,02 kg·m², Moment 0,5 N·m → q = τ·t²/(2J)
        var s = new M()
            .B("W", "MbWorld")
            .B("tau", "Constant", P(("Wert", 0.5)))
            .B("G", "MbRevolute", P(("Daempfung", 0)))
            .B("K", "MbSolid", P(("Form", 1), ("Masse", 4)), V("Abmessungen", 0.1, 0.05, 0))
            .B("q", "ToWorkspace")
            .L("W", 0, "G", 1).L("tau", 0, "G", 0).L("G", 2, "K", 0).L("G", 0, "q", 0)
            .Run(2, 0.01);
        var q = Y(s, "q");
        Assert.Equal(0.5 * 4 / (2 * 0.02), q[^1], 6);
    }

    [Fact]
    public void AeussereKraftInWeltkoordinaten()
    {
        // Schubgelenk längs z, Schwerkraft aus; Kraft (3, 0, 4) N: nur 4 N wirken längs z, x = F·t²/(2m)
        var s = new M()
            .B("W", "MbWorld", null, V("Schwerkraft", 0, 0, 0))
            .B("G", "MbPrismatic")
            .B("K", "MbSolid", P(("Masse", 2)), V("Abmessungen", 0.1, 0.1, 0.1))
            .B("F", "MbForce")
            .B("fx", "Constant", P(("Wert", 3))).B("fz", "Constant", P(("Wert", 4)))
            .B("x", "ToWorkspace")
            .L("W", 0, "G", 1).L("G", 2, "K", 0).L("G", 2, "F", 3).L("fx", 0, "F", 0).L("fz", 0, "F", 2).L("G", 0, "x", 0)
            .Run(1, 0.01);
        Assert.Equal(4.0 / (2 * 2), Y(s, "x")[^1], 6);
    }

    [Fact]
    public void AnsichtBekommtLageUndDrehungJedesKoerpers()
    {
        var s = Pendulum(0.5, Math.PI / 2).Run(0.01, 0.01);
        // Am Anfang liegt der Arm waagrecht (q = 90°): Masse bei (0,5; 0; 0), Achsen um 90° um z gedreht
        // Scope je Welt; je Körper 13 Kanäle: Nummer des Körpers im Modell, Lage, Drehmatrix zeilenweise
        var view = s.Result.Scopes.Single(x => x.Id == "~mehrkoerper:ansicht:W").Channels;
        Assert.Equal(13, view.Length);
        double[] at0 = view.Select(c => c[0]).ToArray();
        Assert.Equal([0, 0.5, 0, 0, 0, -1, 0, 1, 0, 0, 0, 0, 1], at0.Select(v => Math.Round(v, 9) + 0.0));
    }

    [Fact]
    public void FehlerSchleifeUndOhneWelt()
    {
        var loop = new M()
            .B("W", "MbWorld").B("G1", "MbRevolute").B("G2", "MbRevolute").B("K", "MbSolid")
            .L("W", 0, "G1", 1).L("W", 0, "G2", 1).L("G1", 2, "K", 0).L("G2", 2, "K", 0);
        Assert.Contains("Geschlossene kinematische Kette", Assert.Throws<SimulationException>(() => loop.Run(0.1, 0.01)).Message);
        var none = new M().B("G", "MbRevolute").B("K", "MbSolid").L("G", 2, "K", 0);
        Assert.Contains("ohne Welt", Assert.Throws<SimulationException>(() => none.Run(0.1, 0.01)).Message);
        var empty = new M().B("W", "MbWorld").B("G", "MbRevolute").L("W", 0, "G", 1);
        Assert.Contains("kein Körper", Assert.Throws<SimulationException>(() => empty.Run(0.1, 0.01)).Message);
        var wrong = new M().B("W", "MbWorld").B("c", "Constant").B("K", "MbSolid").L("c", 0, "K", 0);
        Assert.Contains("Rahmen-Anschluss", Assert.Throws<SimulationException>(() => wrong.Run(0.1, 0.01)).Message);
    }
}
