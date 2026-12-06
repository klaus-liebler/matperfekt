using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>ode45 (Dormand-Prince mit Schrittweitensteuerung) zwischen den Rasterpunkten der Schrittweite.</summary>
public class Ode45Tests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to, int toPort = 0) =>
        new() { From = new() { Block = from, Port = 0 }, To = new() { Block = to, Port = toPort } };

    /// <summary>PT1 mit T = 0,1 s am Sprung, Raster 0,5 s: mit fester Schrittweite instabil (h/T = 5), ode45 teilt selbst auf</summary>
    private static SimModel Pt1(string solver, double step = 0.5, double? rel = null) => new()
    {
        StopTime = 3, Step = step, Solver = solver, RelTol = rel,
        Blocks = [B("u", "Step", ("Zeit", 0), ("Anfangswert", 0), ("Endwert", 1)), B("p", "PT1", ("K", 2), ("T", 0.1)), B("s", "Scope", ("Eingaenge", 1))],
        Lines = [L("u", "p"), L("p", "s")],
    };

    [Fact]
    public void GrobesRasterBleibtGenau()
    {
        var r = new Simulator(Pt1("ode45", rel: 1e-6), Library.Resolver()).Run();
        var y = r.Scopes[0].Channels[0];
        Assert.Equal(7, r.T.Count); // Ausgaben nur auf dem Raster
        for (var k = 0; k < r.T.Count; k++) Assert.Equal(2 * (1 - Math.Exp(-r.T[k] / 0.1)), y[k], 5);
        Assert.True(r.Accepted > 6, $"{r.Accepted} Schritte");
        Assert.True(r.MinStep < 0.5);
        var rk = new Simulator(Pt1("rk4"), Library.Resolver()).Run().Scopes[0].Channels[0]; // zum Vergleich: h/T = 5 liegt außerhalb des Stabilitätsgebiets
        Assert.True(Math.Abs(rk[^1] - 2) > 1, $"{rk[^1]}");
    }

    [Fact]
    public void SprungZwischenDenRasterpunktenIstHaltepunkt()
    {
        // Sprung bei 0,25 s und Puls (Flanken bei 1,1 und 1,35 s) mitten im Raster 0,5 s: ode45 endet einen Schritt genau dort
        SimModel M(string src, params (string, double)[] p) => new()
        {
            StopTime = 3, Step = 0.5, Solver = "ode45", RelTol = 1e-8,
            Blocks = [B("u", src, p), B("p", "PT1", ("K", 2), ("T", 0.1)), B("s", "Scope", ("Eingaenge", 1))],
            Lines = [L("u", "p"), L("p", "s")],
        };
        var r = new Simulator(M("Step", ("Zeit", 0.25), ("Anfangswert", 0), ("Endwert", 1)), Library.Resolver()).Run();
        for (var k = 0; k < r.T.Count; k++)
            Assert.Equal(r.T[k] < 0.25 ? 0 : 2 * (1 - Math.Exp(-(r.T[k] - 0.25) / 0.1)), r.Scopes[0].Channels[0][k], 6);
        var start = new Simulator(M("Step", ("Zeit", 0), ("Anfangswert", 0), ("Endwert", 1)), Library.Resolver()).Run();
        Assert.True(r.Rejected <= start.Rejected + 2, $"{r.Rejected} verworfen, Sprung bei 0: {start.Rejected}"); // der Sprung kostet kaum Fehlversuche
        var pulse = new Simulator(M("Pulse", ("Amplitude", 1), ("Periode", 10), ("Breite_Prozent", 2.5), ("Verzoegerung", 1.1)), Library.Resolver()).Run();
        double Exact(double t) => t < 1.1 ? 0 : t < 1.35 ? 2 * (1 - Math.Exp(-(t - 1.1) / 0.1)) : 2 * (1 - Math.Exp(-0.25 / 0.1)) * Math.Exp(-(t - 1.35) / 0.1);
        for (var k = 0; k < pulse.T.Count; k++) Assert.Equal(Exact(pulse.T[k]), pulse.Scopes[0].Channels[0][k], 6);
    }

    [Fact]
    public void ToleranzBestimmtAufwandUndFehler()
    {
        double Err(double rel, out int steps)
        {
            var r = new Simulator(Pt1("ode45", 0.1, rel), Library.Resolver()).Run();
            steps = r.Accepted + r.Rejected;
            return r.T.Select((t, k) => Math.Abs(r.Scopes[0].Channels[0][k] - 2 * (1 - Math.Exp(-t / 0.1)))).Max();
        }
        var coarse = Err(1e-3, out var n1);
        var fine = Err(1e-8, out var n2);
        Assert.True(coarse < 1e-2, $"{coarse}");
        Assert.True(fine < 1e-7, $"{fine}");
        Assert.True(n2 > n1);
    }

    [Fact]
    public void StimmtMitRk4BeiFeinemRaster()
    {
        // Regelkreis mit PID und PT2: ode45 und rk4 mit kleiner Schrittweite liefern dasselbe (Sprung bei 0, sonst sieht rk4 ihn schon in der letzten Stufe davor)
        SimModel M(string solver) => new()
        {
            StopTime = 5, Step = 0.01, Solver = solver, RelTol = 1e-8,
            Blocks = [B("w", "Step", ("Zeit", 0), ("Anfangswert", 0), ("Endwert", 1)), B("e", "Sum", ("Vorzeichen2", -1)),
                B("r", "PID", ("Struktur", 0), ("Kp", 2), ("I_aktiv", 1), ("Ki", 1), ("D_aktiv", 0), ("Kd", 0), ("N", 100), ("AntiWindup", 0)),
                B("g", "PT2", ("K", 1), ("D", 0.3), ("w0", 2)), B("s", "Scope", ("Eingaenge", 1))],
            Lines = [L("w", "e"), L("g", "e", 1), L("e", "r"), L("r", "g"), L("g", "s")],
        };
        var a = new Simulator(M("ode45"), Library.Resolver()).Run().Scopes[0].Channels[0];
        var b = new Simulator(M("rk4"), Library.Resolver()).Run().Scopes[0].Channels[0];
        Assert.Equal(b.Count, a.Count);
        for (var k = 0; k < a.Count; k++) Assert.Equal(b[k], a[k], 4);
    }

    [Fact]
    public void DiskreteBloeckeAufDemRaster()
    {
        // Verzögerung z⁻¹ mit Abtastzeit 0,2 s: gleiche Werte wie mit rk4 (beide rechnen ihn auf dem Raster)
        SimModel M(string solver) => new()
        {
            StopTime = 2, Step = 0.1, Solver = solver,
            Blocks = [B("u", "Sine", ("Amplitude", 1), ("Frequenz_Hz", 0.5), ("Phase_rad", 0), ("Offset", 0)), B("d", "UnitDelay", ("Abtastzeit", 0.2), ("Anfangswert", 0)), B("s", "Scope", ("Eingaenge", 1))],
            Lines = [L("u", "d"), L("d", "s")],
        };
        Assert.Equal(new Simulator(M("rk4"), Library.Resolver()).Run().Scopes[0].Channels[0], new Simulator(M("ode45"), Library.Resolver()).Run().Scopes[0].Channels[0]);
    }
}

/// <summary>Stoppzeit inf: nur Schritt für Schritt (Echtzeit), Ergebnisse lassen sich verwerfen</summary>
public class EndlessRunTests
{
    [Fact]
    public void LaeuftOhneEndeUndVerwirft()
    {
        var m = new SimModel
        {
            StopTime = double.PositiveInfinity, Step = 0.01, Solver = "rk4",
            Blocks = [new() { Id = "c", Type = "Constant", P = new() { ["Wert"] = 2 } }, new() { Id = "i", Type = "Integrator", P = new() { ["Startwert"] = 0 } }, new() { Id = "s", Type = "Scope", P = new() { ["Eingaenge"] = 1 } }],
            Lines = [new() { From = new() { Block = "c" }, To = new() { Block = "i" } }, new() { From = new() { Block = "i" }, To = new() { Block = "s" } }],
        };
        var sim = new Simulator(m, Library.Resolver());
        Assert.True(sim.Endless);
        Assert.Contains("inf", Assert.Throws<SimulationException>(() => new Simulator(m, Library.Resolver()).Run()).Message);
        for (var i = 0; i < 1001; i++) Assert.True(sim.Advance());
        sim.Discard();
        Assert.Empty(sim.Result.T);
        for (var i = 0; i < 100; i++) sim.Advance();
        Assert.Equal(100, sim.Result.T.Count);
        Assert.Equal(11, sim.Result.T[^1], 9);
        Assert.Equal(22, sim.Result.Scopes[0].Channels[0][^1], 6);
    }
}

/// <summary>ode45 im Diagramm gegen Ode45 aus dem Skript und gegen RK4 mit sehr kleiner Schrittweite: Van-der-Pol-Oszillator (μ = 1, wie im MATLAB-Beispiel)</summary>
public class VanDerPolTests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to, int toPort = 0) => new() { From = new() { Block = from }, To = new() { Block = to, Port = toPort } };

    /// <summary>x1' = x2, x2' = μ(1 − x1²)x2 − x1, x1(0) = 2, x2(0) = 0</summary>
    private static SimModel Model(string solver, double step, double? rel = null, double? maxStep = null) => new()
    {
        StopTime = 20, Step = step, Solver = solver, RelTol = rel, AbsTol = rel, MaxStep = maxStep,
        Blocks = [B("x1", "Integrator", ("Startwert", 2)), B("x2", "Integrator", ("Startwert", 0)), B("eins", "Constant", ("Wert", 1)),
            B("q", "Product"), B("d", "Sum", ("Vorzeichen2", -1)), B("p", "Product"), B("mu", "Gain", ("K", 1)), B("f", "Sum", ("Vorzeichen2", -1)),
            B("s", "Scope", ("Eingaenge", 1))],
        Lines = [L("x1", "q"), L("x1", "q", 1), L("eins", "d"), L("q", "d", 1), L("d", "p"), L("x2", "p", 1), L("p", "mu"), L("mu", "f"), L("x1", "f", 1), L("f", "x2"), L("x2", "x1"), L("x1", "s")],
    };

    [Fact]
    public void WieSkriptUndFeinesRk4()
    {
        var a = new Simulator(Model("ode45", 0.1, 1e-10), Library.Resolver()).Run();
        var fine = new Simulator(Model("rk4", 1e-4), Library.Resolver()).Run().Scopes[0].Channels[0];
        var x = a.Scopes[0].Channels[0];
        Assert.Equal(201, x.Count);
        for (var k = 0; k < x.Count; k++) Assert.Equal(fine[k * 1000], x[k], 6);
        var (_, y) = MatPerfekt.Scripting.Script.Ode45((t, v) => [v[1], (1 - v[0] * v[0]) * v[1] - v[0]], [0, 20], [2, 0], 1e-10, 1e-10);
        Assert.Equal(y[y.Rows - 1, 0], x[^1], 6);
    }

    [Fact]
    public void MaxStepBegrenztDieSchritte()
    {
        var free = new Simulator(Model("ode45", 1), Library.Resolver()).Run();
        var limited = new Simulator(Model("ode45", 1, maxStep: 0.05), Library.Resolver()).Run();
        Assert.True(limited.Accepted >= 400, $"{limited.Accepted}");
        Assert.True(free.Accepted < limited.Accepted);
    }
}
