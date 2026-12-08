using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Hydraulik (Simulation/Hydraulics.cs) gegen Rechnungen von Hand: Blende (Torricelli), Leitung (Hagen-Poiseuille),
/// Volumen mit Druckbegrenzung, Rückschlagventil, einfachwirkender Zylinder mit Last und Anschlag, 4/3-Ventil mit
/// doppeltwirkendem Zylinder, Pumpe treibt Motor (Übersetzung über das Fördervolumen), Fehler bei falscher Domäne.
/// Einheiten: Druck in bar, Volumenstrom in L/min.
/// </summary>
[Collection("Host")]
public class HydraulicsTests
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
        public M L(string from, int fromPort, string to, int toPort)
        {
            Lines.Add(new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = toPort } });
            return this;
        }
        public M Rec(string id, string from, int port = 0) => B(id, "ToWorkspace").L(from, port, id, 0);
        public Dictionary<string, List<double>> Run(double stop, double h, string solver = "rk4") =>
            new Simulator(new SimModel { StopTime = stop, Step = h, Solver = solver, Blocks = [.. Blocks], Lines = [.. Lines] }, Library.Resolver())
                .Run().Recorded.ToDictionary(x => x.Id, x => x.Y);
    }

    /// <summary>Druckquelle p (Tank links) → Bauteil → Durchflusssensor → Tank; Rückgabe Q in L/min</summary>
    private static double FlowThrough(string type, double p, params (string, double)[] par)
    {
        var y = new M()
            .B("t", "HydraulicReference").B("n", "PhysicalNode").B("q", "HydraulicPressureSource", ("p", p)).B("x", type, par).B("s", "HydraulicFlowSensor")
            .L("q", 0, "x", 0).L("x", 0, "s", 0).L("s", 1, "n", 0).L("n", 0, "t", 0).L("n", 0, "q", 0)
            .Rec("Q", "s").Run(0.01, 0.001);
        return y["Q"][^1];
    }

    [Fact]
    public void BlendeNachTorricelli()
    {
        // Q = Cd·A·√(2Δp/ρ): 10 mm², Cd 0,7, ρ 850, Δp 50 bar → 7,0e-6·√(11765)·60000 = 45,56 L/min
        var expected = 0.7 * 10e-6 * Math.Sqrt(2 * 50e5 / 850) * 60000;
        var q = FlowThrough("Orifice", 50, ("Flaeche", 10), ("Cd", 0.7), ("Dichte", 850), ("Uebergang", 0.01));
        Assert.Equal(expected, q, expected * 1e-6);
        Assert.Equal(45.56, q, 0.01);
        // Rückwärts gleich groß, andersherum
        Assert.Equal(-expected, FlowThrough("Orifice", -50, ("Flaeche", 10), ("Uebergang", 0.01)), expected * 1e-6);
    }

    [Fact]
    public void LeitungNachHagenPoiseuille()
    {
        // d = 10 mm, L = 2 m, ν = 46 mm²/s, ρ = 850, Δp = 10 bar: Q = π d⁴ Δp/(128 ν ρ L)
        var expected = Math.PI * 1e-8 * 10e5 / (128 * 46e-6 * 850 * 2) * 60000;
        Assert.Equal(expected, FlowThrough("HydraulicPipe", 10, ("Durchmesser", 10), ("Laenge", 2)), 1e-9);
    }

    [Fact]
    public void RueckschlagventilSperrtRueckwaerts()
    {
        Assert.Equal(10 * (10 - 0.5) + 1e-4 * 10, FlowThrough("CheckValve", 10, ("Leitwert", 10), ("Oeffnungsdruck", 0.5)), 1e-9);
        Assert.Equal(-1e-4 * 10, FlowThrough("CheckValve", -10), 1e-12);
    }

    [Fact]
    public void VolumenLaedtBisZurDruckbegrenzung()
    {
        // 6 L/min in 1 L Öl mit β = 14 000 bar: ṗ = 0,1 L/s · 14 000 bar / 1 L = 1400 bar/s; DBV öffnet bei 100 bar und lässt
        // 50 L/min bei 105 bar durch: Gleichgewicht bei 100 + 5·6/50 = 100,6 bar (ohne die winzige Leckage)
        var y = new M()
            .B("t", "HydraulicReference").B("n", "PhysicalNode").B("q", "HydraulicFlowSource", ("Q", 6))
            .B("v", "HydraulicVolume", ("Volumen", 1), ("Kompressionsmodul", 14000))
            .B("d", "ReliefValve", ("Einstelldruck", 100), ("Regelbereich", 5), ("Nennvolumenstrom", 50), ("Leckleitwert", 0))
            .B("s", "PressureSensor")
            .L("n", 0, "t", 0).L("n", 0, "q", 0).L("n", 0, "s", 0)
            .L("q", 0, "v", 0).L("q", 0, "d", 0).L("d", 0, "t", 0).L("s", 1, "v", 0)
            .Rec("p", "s").Run(0.3, 1e-4);
        Assert.Equal(70, y["p"][500], 0.01);
        Assert.Equal(100.6, y["p"][^1], 1e-3);
    }

    [Fact]
    public void ZylinderHebtLastBisZumAnschlag()
    {
        // Einfachwirkender Zylinder A = 20 cm², 12 L/min: v = 12/(60 000·0,002) = 0,1 m/s; Last 2000 N → p = 2000/(1e5·0,002) = 10 bar.
        // Hub 0,3 m: nach 3 s am Anschlag, dann begrenzt das DBV (50 bar) den Druck
        var y = new M()
            .B("t", "HydraulicReference").B("n", "PhysicalNode").B("q", "HydraulicFlowSource", ("Q", 12))
            .B("d", "ReliefValve", ("Einstelldruck", 50), ("Regelbereich", 2), ("Nennvolumenstrom", 60))
            .B("z", "SingleActingCylinder", ("Kolbenflaeche", 20), ("Hub", 0.3), ("Totvolumen", 0.05))
            .B("g", "TranslationalReference").B("m", "Mass", ("m", 50)).B("F", "Constant", ("Wert", -2000)).B("f", "ForceSource")
            .B("gn", "PhysicalNode").B("x", "TranslationalMotionSensor").B("s", "PressureSensor")
            .L("n", 0, "t", 0).L("n", 0, "q", 0).L("n", 0, "s", 0)
            .L("q", 0, "z", 0).L("q", 0, "d", 0).L("d", 0, "t", 0).L("s", 1, "z", 0)
            .L("z", 0, "m", 0).L("z", 1, "gn", 0).L("gn", 0, "g", 0)                       // Stange an die Last, Gehäuse fest
            .L("F", 0, "f", 0).L("gn", 0, "f", 1).L("f", 0, "m", 0)                         // Kraft −2000 N auf die Last
            .L("gn", 0, "x", 0).L("x", 2, "m", 0)
            .Rec("p", "s").Rec("v", "x", 0).Rec("xs", "x", 1).Run(5, 1e-3);
        Assert.Equal(0.1, y["v"][2000], 1e-4);
        Assert.Equal(10, y["p"][2000], 0.01);
        Assert.Equal(0.2, y["xs"][2000], 2e-3);
        // am Anschlag: steht, Druck auf dem DBV-Niveau 50 + 2·12/60 = 50,4 bar
        Assert.InRange(y["xs"][^1], 0.3, 0.3005);
        Assert.Equal(0, y["v"][^1], 1e-3);
        Assert.Equal(50.4, y["p"][^1], 0.05);
    }

    [Fact]
    public void WegeventilFaehrtDoppeltwirkendenZylinderAusUndEin()
    {
        // 100 bar an P, ohne Last: v aus 100·A_A = (v·c/K)²·(A_A³ + A_B³), c = 60 000, K = 40/√35 je Kante
        const double aA = 20e-4, aB = 10e-4, c = 60000;
        var k = 40 / Math.Sqrt(35);
        var vOut = k / c * Math.Sqrt(100 * aA / (aA * aA * aA + aB * aB * aB));
        var vIn = k / c * Math.Sqrt(100 * aB / (aA * aA * aA + aB * aB * aB));
        var y = new M()
            .B("t", "HydraulicReference").B("n", "PhysicalNode").B("q", "HydraulicPressureSource", ("p", 100))
            .B("u", "Step", ("Zeit", 1), ("Anfangswert", 1), ("Endwert", -1))
            .B("w", "DirectionalValve43", ("Nennvolumenstrom", 40), ("Nenndruck", 35), ("Leckleitwert", 0))
            .B("z", "DoubleActingCylinder", ("Kolbenflaeche", 20), ("Ringflaeche", 10), ("Hub", 2), ("x0", 1), ("Totvolumen", 0.01))
            .B("g", "TranslationalReference").B("gn", "PhysicalNode").B("m", "Mass", ("m", 5)).B("x", "TranslationalMotionSensor")
            .L("n", 0, "t", 0).L("n", 0, "q", 0)
            .L("u", 0, "w", 0).L("q", 0, "w", 1).L("n", 0, "w", 2)                         // P an die Quelle, T an den Tank
            .L("w", 0, "z", 0).L("w", 1, "z", 1)                                             // A, B an den Zylinder
            .L("z", 0, "m", 0).L("z", 1, "gn", 0).L("gn", 0, "g", 0).L("gn", 0, "x", 0).L("x", 2, "m", 0)
            .Rec("v", "x", 0).Run(2, 1e-4);
        Assert.Equal(vOut, y["v"][9000], vOut * 1e-3);
        Assert.Equal(-vIn, y["v"][^1], vIn * 1e-3);
    }

    [Fact]
    public void PumpeTreibtMotor()
    {
        // Pumpe 10 cm³ bei 1500 1/min → 15 L/min; Motor 20 cm³ dreht halb so schnell. Last b = 0,1 N·m·s/rad:
        // M = 0,1·ω_M, Δp = 20π·M/V_M; die Pumpe braucht M_P = V_P·Δp/(20π) = M/2
        var w = 1500 * 2 * Math.PI / 60;
        var y = new M()
            .B("t", "HydraulicReference").B("n", "PhysicalNode").B("g", "RotationalReference").B("gn", "PhysicalNode")
            .B("W", "Constant", ("Wert", w)).B("a", "AngularVelocitySource")
            .B("p", "HydraulicPump", ("Foerdervolumen", 10), ("Leckleitwert", 0))
            .B("vol", "HydraulicVolume", ("Volumen", 0.2))
            .B("mo", "HydraulicMotor", ("Foerdervolumen", 20), ("Leckleitwert", 0))
            .B("b", "RotationalDamper", ("b", 0.1)).B("ms", "RotationalMotionSensor").B("ps", "PressureSensor").B("ts", "TorqueSensor")
            .L("W", 0, "a", 0).L("gn", 0, "g", 0).L("gn", 0, "a", 1).L("a", 0, "ts", 0).L("ts", 1, "p", 0)  // Welle über Momentensensor
            .L("n", 0, "t", 0).L("n", 0, "p", 1)                                               // Saugseite am Tank
            .B("hp", "PhysicalNode").B("wn", "PhysicalNode")
            .L("p", 0, "hp", 0).L("hp", 0, "vol", 0).L("hp", 0, "mo", 0).L("mo", 0, "n", 0)     // Druckseite → Motor → Tank
            .L("mo", 1, "wn", 0).L("wn", 0, "b", 0).L("b", 0, "gn", 0)                          // Motorwelle an die Last
            .L("gn", 0, "ms", 0).L("ms", 2, "wn", 0).L("n", 0, "ps", 0).L("ps", 1, "hp", 0)
            .Rec("wm", "ms", 0).Rec("dp", "ps").Rec("mp", "ts").Run(2, 1e-3);
        var wm = w / 2;
        Assert.Equal(wm, y["wm"][^1], 1e-4);
        Assert.Equal(20 * Math.PI * 0.1 * wm / 20, y["dp"][^1], 1e-3);
        Assert.Equal(0.1 * wm / 2, y["mp"][^1], 1e-4);
    }

    [Fact]
    public void FalscheDomaene()
    {
        var e = Assert.Throws<SimulationException>(() => new M().B("o", "Orifice").B("r", "Resistor").L("o", 0, "r", 0).Run(1, 0.1));
        Assert.Contains("Hydraulischer Anschluss", e.Message);
    }
}
