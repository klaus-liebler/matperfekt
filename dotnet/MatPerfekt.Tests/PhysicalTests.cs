using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Physikalische Modellierung (Physical.cs, PhysicalLibrary.cs): Netze aus Elektrik und Mechanik gegen analytische
/// Lösungen und gegen dieselben Systeme aus kausalen Blöcken, Anfangswerte, Durchgriff, Regelkreis über das Netz,
/// Systemzustand und Fehlermeldungen.
/// </summary>
[Collection("Host")]
public class PhysicalTests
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
        public M V(string id, string name, double[] v) { Blocks.Single(b => b.Id == id).V[name] = v; return this; }
        /// <summary>Linie von Ausgang (oder rechtem Anschluss) zu Eingang (oder linkem Anschluss)</summary>
        public M L(string from, int fromPort, string to, int toPort)
        {
            Lines.Add(new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = toPort } });
            return this;
        }
        public M Rec(string id, string from, int port = 0) => B(id, "ToWorkspace").L(from, port, id, 0);
        public SimModel Model(double stop, double h, string solver = "rk4") =>
            new() { StopTime = stop, Step = h, Solver = solver, Blocks = [.. Blocks], Lines = [.. Lines] };
        public Dictionary<string, List<double>> Run(double stop, double h, string solver = "rk4") =>
            new Simulator(Model(stop, h, solver), Library.Resolver()).Run().Recorded.ToDictionary(x => x.Id, x => x.Y);
    }

    [Theory]
    [InlineData("rk4")]
    [InlineData("ode45")]
    [InlineData("euler")]
    public void RcGliedLaedtWieBerechnet(string solver)
    {
        // Quelle 10 V (Plus rechts), R = 1 kΩ, C = 1 mF: τ = 1 s
        var m = new M()
            .B("q", "VoltageSourceDC", ("U", 10)).B("r", "Resistor", ("R", 1000)).B("c", "Capacitor", ("C", 1e-3), ("v0", 0))
            .B("gnd", "ElectricalReference").B("s", "VoltageSensor")
            .L("q", 0, "r", 0).L("r", 0, "c", 0).L("c", 0, "gnd", 0).L("c", 0, "q", 0)
            .L("c", 0, "s", 0).L("s", 1, "c", 0);   // Sensor links an der Masse, rechts am oberen Knoten
        m.Rec("v", "s");
        var v = m.Run(5, 0.01, solver)["v"];
        for (int k = 0; k <= 500; k += 25) Assert.Equal(10 * (1 - Math.Exp(-k * 0.01)), v[k], 2);
        Assert.Equal(0, v[0], 6);
    }

    [Fact]
    public void FederMasseDaempferWieUebertragungsfunktion()
    {
        // Kraftsprung 2 N bei t = 0,5 s auf m = 1 kg, k = 40 N/m, b = 2 N·s/m; Vergleich mit 1/(m s² + b s + k)
        var m = new M()
            .B("F", "Step", ("Zeit", 0.5), ("Endwert", 2), ("Anfangswert", 0))
            .B("src", "ForceSource").B("ref", "TranslationalReference").B("mass", "Mass", ("m", 1), ("v0", 0))
            .B("k", "TranslationalSpring", ("k", 40), ("x0", 0)).B("b", "TranslationalDamper", ("b", 2))
            .B("sens", "TranslationalMotionSensor", ("x0", 0))
            .B("tf", "TransferFcn")
            .V("tf", "Zaehler", [1]).V("tf", "Nenner", [1, 2, 40])
            .L("F", 0, "src", 0)                   // Signal → Quelle
            .L("src", 0, "mass", 0)                // Quelle rechts → Masse
            .L("src", 0, "k", 0).L("k", 0, "ref", 0)
            .L("src", 0, "b", 0).L("b", 0, "ref", 0)
            .L("b", 0, "src", 1)                   // Quelle links an die Referenz
            .L("b", 0, "sens", 0).L("sens", 2, "mass", 0)
            .L("F", 0, "tf", 0);
        m.Rec("x", "sens", 1).Rec("v", "sens", 0).Rec("xr", "tf");
        var r = m.Run(5, 0.002);
        var max = r["xr"].Max(Math.Abs);
        Assert.True(max > 0.05);
        // BDF2 verliert am Sprung des Eingangs eine Ordnung: 0,5 % der Auslenkung
        for (int k = 0; k < r["x"].Count; k++) Assert.True(Math.Abs(r["x"][k] - r["xr"][k]) < 5e-3 * max, $"k = {k}: {r["x"][k]} statt {r["xr"][k]}");
        Assert.InRange(r["x"][^1], 0.045, 0.055);   // schwingt um F/k = 0,05 m aus
    }

    /// <summary>Gleichstrommotor an 12 V, Drehzahl wie die Zustandsraumform des Motors</summary>
    [Fact]
    public void GleichstrommotorWieZustandsraum()
    {
        double R = 2, L = 0.01, k = 0.1, J = 1e-3, b = 1e-4, U = 12;
        var m = new M()
            .B("u", "VoltageSourceDC", ("U", U)).B("gnd", "ElectricalReference").B("rot", "RotationalReference")
            .B("mot", "DCMotor", ("R", R), ("L", L), ("k", k), ("J", J), ("b", b))
            .B("sens", "RotationalMotionSensor").B("minus", "PhysicalNode").B("shaft", "PhysicalNode")
            .L("u", 0, "mot", 0)                                                   // Plus an +
            .L("minus", 0, "mot", 1).L("minus", 0, "u", 0).L("minus", 0, "gnd", 0) // − an die Masse
            .L("mot", 1, "rot", 0).L("mot", 1, "sens", 0)                          // Gehäuse an die Referenz, Sensor links daran
            .L("mot", 0, "shaft", 0).L("sens", 2, "shaft", 0);                     // Welle an Sensor rechts
        m.Rec("w", "sens", 0);
        // Referenz: x = [i; ω], dx = [[−R/L, −k/L], [k/J, −b/J]] x + [1/L; 0] U
        m.B("U", "Constant", ("Wert", U)).B("ss", "StateSpace")
            .V("ss", "A", [-R / L, -k / L, k / J, -b / J]).V("ss", "B", [1 / L, 0]).V("ss", "C", [0, 1]).V("ss", "D", [0]).V("ss", "Anfangszustand", [0, 0])
            .L("U", 0, "ss", 0).Rec("wr", "ss");
        var r = m.Run(2, 0.0005);
        var wss = k * U / (k * k + R * b);
        Assert.Equal(wss, r["w"][^1], 1);
        Assert.Equal(r["wr"][^1], r["w"][^1], 2);
        for (int i = 0; i < r["w"].Count; i += 20) Assert.True(Math.Abs(r["w"][i] - r["wr"][i]) < 5e-3 * wss, $"i = {i}: {r["w"][i]} statt {r["wr"][i]}");
    }

    [Fact]
    public void GetriebeUebersetztDrehzahlUndTraegheit()
    {
        // Moment 1 N·m auf J1 = 0,1; Getriebe n = 2; J2 = 0,4 → J am Eingang = 0,1 + 0,4/4 = 0,2: ω1 = 5·t, ω2 = 2,5·t
        var m = new M()
            .B("T", "Constant", ("Wert", 1)).B("src", "TorqueSource").B("ref", "RotationalReference")
            .B("j1", "Inertia", ("J", 0.1)).B("g", "Gear", ("Uebersetzung", 2)).B("j2", "Inertia", ("J", 0.4))
            .B("s1", "RotationalMotionSensor").B("s2", "RotationalMotionSensor").B("n0", "PhysicalNode")
            .L("T", 0, "src", 0).L("n0", 0, "src", 1).L("n0", 0, "ref", 0)
            .L("src", 0, "j1", 0).L("src", 0, "g", 0).L("g", 0, "j2", 0)
            .L("n0", 0, "s1", 0).L("s1", 2, "j1", 0).L("n0", 0, "s2", 0).L("s2", 2, "j2", 0);
        m.Rec("w1", "s1", 0).Rec("w2", "s2", 0).Rec("phi2", "s2", 1);
        var r = m.Run(2, 0.01);
        Assert.Equal(10, r["w1"][^1], 6);
        Assert.Equal(5, r["w2"][^1], 6);
        Assert.Equal(5, r["phi2"][^1], 3);       // ∫ 2,5·t dt bis 2 s
    }

    [Fact]
    public void StarrVerbundeneMassenErhaltenDenImpuls()
    {
        // 1 kg mit 3 m/s und 2 kg mit 0 m/s am selben Knoten: gemeinsam 1 m/s ab t = 0
        var m = new M()
            .B("a", "Mass", ("m", 1), ("v0", 3)).B("b", "Mass", ("m", 2), ("v0", 0)).B("kn", "PhysicalNode")
            .B("ref", "TranslationalReference").B("s", "TranslationalMotionSensor")
            .L("kn", 0, "a", 0).L("kn", 0, "b", 0).L("s", 2, "a", 0)              // Sensor rechts an den Massen
            .B("r0", "PhysicalNode").L("r0", 0, "ref", 0).L("r0", 0, "s", 0);      // links an der Referenz
        m.Rec("v", "s");
        var v = m.Run(1, 0.01)["v"];
        Assert.Equal(1, v[0], 6);
        Assert.Equal(1, v[^1], 6);
    }

    [Fact]
    public void RadAnAchseUndMasse()
    {
        // 6 N·m an einem Rad r = 0,3 m auf 10 kg: a = 6/(0,3·10) = 2 m/s²
        var m = new M()
            .B("T", "Constant", ("Wert", 6)).B("src", "TorqueSource").B("ref", "RotationalReference").B("ax", "WheelAxle", ("Radius", 0.3))
            .B("car", "Mass", ("m", 10)).B("s", "TranslationalMotionSensor").B("tref", "TranslationalReference").B("n", "PhysicalNode")
            .L("T", 0, "src", 0).L("src", 0, "ax", 0).L("ax", 0, "car", 0)
            .L("n", 0, "src", 1).L("n", 0, "ref", 0)
            .B("tn", "PhysicalNode").L("tn", 0, "tref", 0).L("tn", 0, "s", 0).L("s", 2, "car", 0);
        m.Rec("v", "s", 0);
        var v = m.Run(1, 0.01)["v"];
        Assert.Equal(2, v[^1], 6);
    }

    [Fact]
    public void DurchgriffNurWennEinSensorSofortAbhaengt()
    {
        // Spannungsteiler: Sensor folgt dem Eingang im selben Schritt
        var m = new M()
            .B("t", "Clock").B("q", "ControlledVoltageSource").B("r1", "Resistor", ("R", 100)).B("r2", "Resistor", ("R", 100))
            .B("gnd", "ElectricalReference").B("s", "VoltageSensor").B("n", "PhysicalNode")
            .L("t", 0, "q", 0).L("q", 0, "r1", 0).L("r1", 0, "r2", 0).L("r2", 0, "n", 0)
            .L("n", 0, "gnd", 0).L("n", 0, "q", 1).L("n", 0, "s", 0).L("s", 1, "r2", 0);
        m.Rec("y", "s");
        var y = m.Run(1, 0.1)["y"];
        for (int k = 0; k < y.Count; k++) Assert.Equal(k * 0.1 / 2, y[k], 9);
    }

    [Fact]
    public void DrehzahlregelungUeberDasNetzOhneAlgebraischeSchleife()
    {
        // P-Regler: u = Kp·(w − ω) an den Motor; Strecke ohne Durchgriff, also keine algebraische Schleife
        double R = 2, L = 0.01, k = 0.1, J = 1e-3, b = 1e-4, Kp = 5, w = 100;
        var m = new M()
            .B("w", "Constant", ("Wert", w)).B("e", "Sum", ("Vorzeichen2", -1)).B("kp", "Gain", ("K", Kp))
            .B("q", "ControlledVoltageSource").B("mot", "DCMotor", ("R", R), ("L", L), ("k", k), ("J", J), ("b", b))
            .B("gnd", "ElectricalReference").B("rot", "RotationalReference").B("s", "RotationalMotionSensor")
            .B("minus", "PhysicalNode").B("case", "PhysicalNode").B("shaft", "PhysicalNode")
            .L("w", 0, "e", 0).L("s", 0, "e", 1).L("e", 0, "kp", 0).L("kp", 0, "q", 0)
            .L("q", 0, "mot", 0).L("minus", 0, "mot", 1).L("minus", 0, "q", 1).L("minus", 0, "gnd", 0)
            .L("mot", 0, "shaft", 0).L("mot", 1, "case", 0).L("case", 0, "rot", 0).L("case", 0, "s", 0)
            .L("s", 2, "shaft", 0);
        m.Rec("om", "s", 0);
        var om = m.Run(2, 0.0005)["om"];
        Assert.Equal(Kp * w / (Kp + R * b / k + k), om[^1], 2);
    }

    [Fact]
    public void EinwegGleichrichterMitDiode()
    {
        // 10 V Sinus über Diode (Vf = 0,6 V, Ron = 0,3 Ω) auf 100 Ω: Spitze (10 − 0,6)·100/100,3, negativ fast 0
        var m = new M()
            .B("sin", "Sine", ("Amplitude", 10), ("Frequenz_Hz", 1), ("Phase_rad", 0), ("Offset", 0)).B("q", "ControlledVoltageSource").B("d", "Diode")
            .B("r", "Resistor", ("R", 100)).B("gnd", "ElectricalReference").B("s", "VoltageSensor").B("n", "PhysicalNode")
            .L("sin", 0, "q", 0).L("q", 0, "d", 0).L("d", 0, "r", 0).L("r", 0, "n", 0)
            .L("n", 0, "gnd", 0).L("n", 0, "q", 1).L("n", 0, "s", 0).L("s", 1, "r", 0);
        m.Rec("y", "s");
        var y = m.Run(1, 0.001)["y"];
        Assert.Equal(9.4 * 100 / 100.3, y.Max(), 3);
        Assert.True(y.Min() > -1e-5);
    }

    [Fact]
    public void SystemzustandFortsetzenWieAmStueck()
    {
        M Build() => new M()
            .B("q", "VoltageSourceDC", ("U", 10)).B("r", "Resistor", ("R", 1000)).B("l", "Inductor", ("L", 100)).B("c", "Capacitor", ("C", 1e-4))
            .B("gnd", "ElectricalReference").B("s", "VoltageSensor").B("n", "PhysicalNode")
            .L("q", 0, "r", 0).L("r", 0, "l", 0).L("l", 0, "c", 0).L("c", 0, "n", 0)
            .L("n", 0, "gnd", 0).L("n", 0, "q", 0).L("n", 0, "s", 0).L("s", 1, "c", 0)
            .Rec("v", "s");
        var whole = new Simulator(Build().Model(2, 0.01), Library.Resolver()).Run().Recorded.Single(x => x.Id == "v").Y;
        var first = Build().Model(1, 0.01); first.SaveFinalState = true;
        var sim = new Simulator(first, Library.Resolver());
        sim.Run();
        var state = sim.SaveState().ToJson();
        var second = Build().Model(2, 0.01); second.InitialState = state;
        var rest = new Simulator(second, Library.Resolver()).Run().Recorded.Single(x => x.Id == "v").Y;
        Assert.Equal(whole[^1], rest[^1], 12);
    }

    [Fact]
    public void SkriptKenntDieAnschluesseDerBauteile()
    {
        // Shared/PhysicalPorts.cs (für Model.Connect im Skript) muss zur Bibliothek passen
        Assert.Equal(Library.PhysicalSignalInputs().OrderBy(kv => kv.Key), Library.PhysicalSignalInputsOfScript().OrderBy(kv => kv.Key));
    }

    [Fact]
    public void FehlerMeldungen()
    {
        // ohne Masse: Netz unbestimmt
        var e = Assert.Throws<SimulationException>(() => new M()
            .B("q", "VoltageSourceDC").B("r", "Resistor").L("q", 0, "r", 0).L("r", 0, "q", 0).Rec("x", "r", 0).Run(1, 0.1));
        Assert.Contains("Physikalischer Anschluss", e.Message);
        e = Assert.Throws<SimulationException>(() => new M()
            .B("q", "VoltageSourceDC").B("r", "Resistor").L("q", 0, "r", 0).L("r", 0, "q", 0).Run(1, 0.1));
        Assert.Contains("Referenz", e.Message);
        // Elektrik an Mechanik
        e = Assert.Throws<SimulationException>(() => new M().B("r", "Resistor").B("m", "Mass").L("r", 0, "m", 0).Run(1, 0.1));
        Assert.Contains("Elektrischer Anschluss", e.Message);
        // unzulässiger Parameter
        e = Assert.Throws<SimulationException>(() => new M().B("r", "Resistor", ("R", 0)).B("g", "ElectricalReference").L("r", 0, "g", 0).Run(1, 0.1));
        Assert.Equal("r", e.BlockId);
        Assert.Contains("R muss größer als 0", e.Message);
    }
}
