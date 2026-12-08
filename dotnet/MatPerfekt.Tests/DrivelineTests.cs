using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Antriebsstrang (Simulation/Driveline.cs) gegen Rechnungen von Hand: Kupplung schleift mit konstantem Moment und haftet dann,
/// Bremse hält in J·ω₀/M an, Schaltgetriebe und Leerlauf, offenes Differential (Drehzahl und Momentenaufteilung),
/// Reifenkraft nach der Magic Formula, Ausrollen gegen den Luftwiderstand, Hangabtrieb, Motorkennlinie, Leistungsgrenze des E-Motors.
/// </summary>
[Collection("Host")]
public class DrivelineTests
{
    private sealed class M
    {
        public readonly List<SimBlockInstance> Blocks = [];
        public readonly List<SimLine> Lines = [];
        public M B(string id, string type, params (string, double)[] p)
        {
            Blocks.Add(new() { Id = id, Type = type, P = p.ToDictionary(x => x.Item1, x => x.Item2), V = new(), S = new() });
            return this;
        }
        public M V(string id, string name, params double[] v) { Blocks.Single(b => b.Id == id).V[name] = v; return this; }
        public M L(string from, int fromPort, string to, int toPort)
        {
            Lines.Add(new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = toPort } });
            return this;
        }
        public M Rec(string id, string from, int port = 0) => B(id, "ToWorkspace").L(from, port, id, 0);
        /// <summary>Knoten G an der Drehreferenz</summary>
        public M Ground(string g = "G") => B(g, "PhysicalNode").B(g + "ref", "RotationalReference").L(g, 0, g + "ref", 0);
        /// <summary>Drehbewegungssensor zwischen G und dem Knoten (linker Anschluss) node, ω nach id</summary>
        public M Omega(string id, string to, int port = 0, string g = "G") => B(id + "s", "RotationalMotionSensor").L(g, 0, id + "s", 0).L(id + "s", 2, to, port).Rec(id, id + "s");
        public Dictionary<string, List<double>> Run(double stop, double h) =>
            new Simulator(new SimModel { StopTime = stop, Step = h, Solver = "rk4", Blocks = [.. Blocks], Lines = [.. Lines] }, Library.Resolver())
                .Run().Recorded.ToDictionary(x => x.Id, x => x.Y);
    }

    [Fact]
    public void KupplungSchleiftUndHaftet()
    {
        // 100 rad/s gegen J = 0,1 kg·m², 10 N·m ab t = 0,5 s: dω/dt = 100 rad/s², gleich schnell bei t = 1,5 s
        var y = new M().Ground()
            .B("W", "Constant", ("Wert", 100)).B("a", "AngularVelocitySource").B("u", "Step", ("Zeit", 0.5), ("Anfangswert", 0), ("Endwert", 1))
            .B("k", "Clutch", ("Moment", 10)).B("J", "Inertia", ("J", 0.1))
            .L("W", 0, "a", 0).L("G", 0, "a", 1).L("u", 0, "k", 0).L("a", 0, "k", 1).L("k", 0, "J", 0)
            .Omega("w", "J").Run(2, 1e-3);
        Assert.Equal(0, y["w"][400], 1e-9);
        Assert.Equal(50, y["w"][1000], 0.1);   // Einkuppeln im Hauptschritt bei t = 0,5: höchstens eine Schrittweite versetzt
        Assert.Equal(100, y["w"][^1], 0.01);
    }

    [Fact]
    public void BremseHaeltAn()
    {
        // J = 0,1, ω₀ = 100 rad/s, 10 N·m: Stillstand nach J·ω₀/M = 1 s
        var y = new M().Ground()
            .B("u", "Constant", ("Wert", 1)).B("b", "Brake", ("Moment", 10)).B("J", "Inertia", ("J", 0.1), ("w0", 100)).B("N", "PhysicalNode")
            .L("u", 0, "b", 0).L("N", 0, "b", 1).L("N", 0, "J", 0)
            .Omega("w", "N").Run(2, 1e-3);
        Assert.Equal(50, y["w"][500], 0.01);
        Assert.Equal(0, y["w"][^1], 0.01);
    }

    [Fact]
    public void SchaltgetriebeUndLeerlauf()
    {
        // 100 rad/s, 2. Gang (i = 2): 50 rad/s; ab t = 1 s Leerlauf, J = 1 und b = 1 laufen mit τ = 1 s aus
        var y = new M().Ground()
            .B("W", "Constant", ("Wert", 100)).B("a", "AngularVelocitySource").B("g", "Step", ("Zeit", 1), ("Anfangswert", 2), ("Endwert", 0))
            .B("x", "Gearbox").V("x", "Uebersetzungen", 3, 2, 1).B("O", "PhysicalNode").B("J", "Inertia", ("J", 1), ("w0", 50))
            .B("d", "RotationalDamper", ("b", 1)).B("R", "RotationalReference")
            .L("W", 0, "a", 0).L("G", 0, "a", 1).L("g", 0, "x", 0).L("a", 0, "x", 1).L("x", 0, "O", 0).L("O", 0, "J", 0).L("O", 0, "d", 0).L("d", 0, "R", 0)
            .Omega("w", "O").Run(2, 1e-3);
        Assert.Equal(50, y["w"][900], 1e-6);
        // Umschalten im Hauptschritt bei t = 1: auf 0,1 % genau
        Assert.Equal(50 * Math.Exp(-1), y["w"][^1], 0.02);
    }

    [Fact]
    public void DifferentialTeiltMomentGleich()
    {
        // ω_ein = 10 rad/s, n = 4, linke Seite blockiert: ω_r = 2·10/4 = 5 rad/s; Last 2 N·m·s/rad → M_r = 10 N·m = M_l, M_ein = 5 N·m
        var y = new M().Ground()
            .B("W", "Constant", ("Wert", 10)).B("a", "AngularVelocitySource").B("t", "TorqueSensor").B("D", "Differential", ("Uebersetzung", 4))
            .B("L", "RotationalReference").B("R", "PhysicalNode").B("d", "RotationalDamper", ("b", 2)).B("Rr", "RotationalReference")
            .L("W", 0, "a", 0).L("G", 0, "a", 1).L("a", 0, "t", 0).L("t", 1, "D", 0)
            .L("D", 0, "L", 0).L("D", 1, "R", 0).L("R", 0, "d", 0).L("d", 0, "Rr", 0)
            .Omega("w", "R").Rec("m", "t").Run(0.1, 1e-3);
        Assert.Equal(5, y["w"][^1], 1e-6);
        Assert.Equal(5, y["m"][^1], 1e-6);
    }

    [Fact]
    public void ReifenkraftNachMagicFormula()
    {
        // ω·r = 3,3 m/s bei v = 3 m/s: κ = 0,1; F = F_z·D·sin(C·atan(Bκ − E(Bκ − atan Bκ)))
        var y = new M().Ground()
            .B("W", "Constant", ("Wert", 11)).B("a", "AngularVelocitySource").B("r", "Tire", ("Radius", 0.3), ("Radlast", 3000))
            .B("V", "Constant", ("Wert", 3)).B("v", "VelocitySource").B("T", "TranslationalReference").B("TN", "PhysicalNode")
            .B("f", "ForceSensor").B("VN", "PhysicalNode")
            .L("W", 0, "a", 0).L("G", 0, "a", 1).L("a", 0, "r", 0)
            .L("TN", 0, "T", 0).L("V", 0, "v", 0).L("TN", 0, "v", 1).L("v", 0, "VN", 0)
            .L("r", 0, "f", 0).L("f", 1, "VN", 0).Rec("F", "f").Run(0.01, 1e-3);
        double bk = 10 * 0.1, expected = 3000 * Math.Sin(1.9 * Math.Atan(bk - 0.97 * (bk - Math.Atan(bk))));
        Assert.Equal(expected, y["F"][^1], 1e-6);
        Assert.InRange(expected, 2500, 3000);
    }

    [Fact]
    public void FahrzeugRolltAusUndRolltRueckwaerts()
    {
        // nur Luftwiderstand k = ½·1,2·0,8: v(t) = v₀/(1 + k·v₀·t/m)
        var y = new M()
            .B("F", "VehicleBody", ("Masse", 1000), ("cwA", 0.8), ("Rollwiderstand", 0), ("v0", 20))
            .B("T", "TranslationalReference").B("TN", "PhysicalNode").B("s", "TranslationalMotionSensor")
            .L("TN", 0, "T", 0).L("TN", 0, "s", 0).L("s", 2, "F", 0).Rec("v", "s").Run(10, 1e-2);
        Assert.Equal(20 / (1 + 0.48 * 20 * 10 / 1000), y["v"][^1], 1e-4);
        // 10 % Steigung ohne Antrieb: a = −g·sin(atan 0,1)
        y = new M()
            .B("F", "VehicleBody", ("Masse", 1000), ("cwA", 0), ("Rollwiderstand", 0), ("Steigung", 10))
            .B("T", "TranslationalReference").B("TN", "PhysicalNode").B("s", "TranslationalMotionSensor")
            .L("TN", 0, "T", 0).L("TN", 0, "s", 0).L("s", 2, "F", 0).Rec("v", "s").Run(1, 1e-2);
        Assert.Equal(-9.81 * Math.Sin(Math.Atan(0.1)), y["v"][^1], 1e-6);
    }

    [Fact]
    public void MotorNachKennlinie()
    {
        // 1400 1/min (zwischen 1200 → 450 und 1600 → 480 N·m: 465), Schleppmoment 40·1400/2400: M = 441,67 N·m
        var w = 1400 * Math.PI / 30;
        var y = new M().Ground()
            .B("W", "Constant", ("Wert", w)).B("a", "AngularVelocitySource").B("t", "TorqueSensor").B("u", "Constant", ("Wert", 1))
            .B("e", "Engine", ("n0", 1400))
            .L("W", 0, "a", 0).L("G", 0, "a", 1).L("a", 0, "t", 0).L("u", 0, "e", 0).L("t", 1, "e", 1)
            .Rec("m", "t").Rec("n", "e", 0).Rec("P", "e", 1).Run(0.05, 1e-3);
        var m = 465 - 40 * 1400.0 / 2400;
        Assert.Equal(-m, y["m"][^1], 1e-6);
        Assert.Equal(1400, y["n"][^1], 1e-6);
        Assert.Equal(m * w / 1000, y["P"][^1], 1e-6);
    }

    [Fact]
    public void ElektromotorBegrenztMomentUndLeistung()
    {
        foreach (var (w, expected) in new[] { (100.0, 200.0), (500.0, 160.0) })
        {
            var y = new M().Ground()
                .B("W", "Constant", ("Wert", w)).B("a", "AngularVelocitySource").B("t", "TorqueSensor").B("u", "Constant", ("Wert", 300))
                .B("e", "ElectricMotor", ("Maximalmoment", 200), ("Maximalleistung", 80), ("Wirkungsgrad", 0.9), ("w0", w))
                .L("W", 0, "a", 0).L("G", 0, "a", 1).L("a", 0, "t", 0).L("u", 0, "e", 0).L("t", 1, "e", 1)
                .Rec("m", "t").Rec("P", "e").Run(0.05, 1e-3);
            Assert.Equal(-expected, y["m"][^1], 1e-6);
            Assert.Equal(expected * w / 0.9 / 1000, y["P"][^1], 1e-6);
        }
    }

    [Fact]
    public void OffeneKupplungUndLeerlaufVorDemErstenSchritt()
    {
        // Vor dem ersten Hauptschritt ist der Gang noch 0 (Eingänge unbekannt), die Kupplung offen: Die Welle zwischen beiden
        // hat nur die Trägheit des Getriebes. Ohne sie wäre das Netz singulär. Danach: Gang 2, Kupplung greift, Motor zieht hoch
        var y = new M()
            .B("u", "Constant", ("Wert", 1)).B("E", "Engine", ("J", 0.5), ("n0", 1000)).B("S", "PhysicalNode")
            .B("c", "Step", ("Zeit", 0.1), ("Anfangswert", 0), ("Endwert", 1)).B("K", "Clutch", ("Moment", 600))
            .B("g", "Constant", ("Wert", 2)).B("X", "Gearbox").V("X", "Uebersetzungen", 4, 2).B("J", "Inertia", ("J", 2))
            .L("u", 0, "E", 0).L("S", 0, "E", 1).L("c", 0, "K", 0).L("S", 0, "K", 1).L("g", 0, "X", 0).L("K", 0, "X", 1).L("X", 0, "J", 0)
            .Ground().Omega("w", "J").Rec("n", "E", 0).Run(3, 1e-3);
        Assert.Equal(0, y["w"][50], 1e-9);
        // gekuppelt: Motor und Last gleich schnell (über i = 2), beide beschleunigen
        Assert.Equal(y["n"][^1] * Math.PI / 30 / 2, y["w"][^1], 0.05);
        Assert.True(y["w"][^1] > y["w"][2000]);
    }

    [Fact]
    public void DrehzahlreglerOhneAlgebraischeSchleife()
    {
        // Drehzahl → P-Regler → Fahrpedal → Motor: Die Drehzahl folgt aus dem Zustand, kein Durchgriff von Pedal zu Drehzahl.
        // Die Leistung des Motors hängt zwar sofort vom Pedal ab, führt aber nicht zurück: keine algebraische Schleife.
        // Stationär im Leerlauf gegen Schleppmoment 40·n/2400 und Volllast 450 bei 2000: (2000 − n)·0,01·450 = 40·n/2400 (ungefähr)
        var y = new M()
            .B("E", "Engine", ("J", 0.5), ("n0", 1000)).B("S", "PhysicalNode").B("J", "Inertia", ("J", 1), ("w0", 1000 * Math.PI / 30))
            .B("soll", "Constant", ("Wert", 2000)).B("d", "Sum", ("Vorzeichen2", -1)).B("k", "Gain", ("K", 0.01))
            .B("sat", "Saturation", ("Min", 0), ("Max", 1))
            .L("soll", 0, "d", 0).L("E", 0, "d", 1).L("d", 0, "k", 0).L("k", 0, "sat", 0).L("sat", 0, "E", 0)
            .L("S", 0, "E", 1).L("S", 0, "J", 0)
            .Rec("n", "E", 0).Rec("P", "E", 1).Run(5, 1e-3);
        var n = y["n"][^1];
        Assert.InRange(n, 1950, 2000);
        Assert.Equal(0, y["P"][^1], 0.1); // Leerlauf ohne Last: abgegebene Leistung null
    }
}
