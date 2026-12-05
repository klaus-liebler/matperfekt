// Simulationskern für Blockdiagramme. Gleiche Semantik wie früher web/src/engine/simulator.ts:
// feste Schrittweite (RK4, Heun, Euler), Ausführungsreihenfolge nach Durchgriff (Simulinks "sorted order"),
// update() nach der Integration mit den Ein- und Ausgängen des Hauptschritts.
using System.Globalization;

namespace MatPerfekt.Simulation;

public sealed class SimulationException(string message, string? blockId = null) : Exception(message)
{
    public string? BlockId { get; } = blockId;
}

/// <summary>Parameter eines Blocks, getrennt nach Skalaren und Vektoren (wie resolve() in web/src/engine/block.ts).</summary>
public sealed class Resolved
{
    // Namen interniert: Blöcke fragen mit Literalen ("K"), die findet schon der Vergleich der Referenzen (schnell im WASM-Interpreter)
    private string[] names;
    private double[] values;
    public Dictionary<string, double[]> V { get; }

    public Resolved(IDictionary<string, double>? p = null, IDictionary<string, double[]>? v = null)
    {
        names = p?.Keys.Select(string.Intern).ToArray() ?? [];
        values = p?.Values.ToArray() ?? [];
        V = v != null ? new(v) : new();
    }

    /// <summary>Skalarer Parameter, NaN wenn es ihn nicht gibt (wie undefined in JavaScript)</summary>
    public double this[string name] => TryGet(name, out var v) ? v : double.NaN;

    public bool TryGet(string name, out double value)
    {
        var n = names;
        for (var i = 0; i < n.Length; i++) if ((object)n[i] == name) { value = values[i]; return true; }
        for (var i = 0; i < n.Length; i++) if (n[i] == name) { value = values[i]; return true; }
        value = double.NaN;
        return false;
    }

    public void Set(string name, double value)
    {
        for (var i = 0; i < names.Length; i++) if (names[i] == name) { values[i] = value; return; }
        names = [.. names, string.Intern(name)];
        values = [.. values, value];
    }
}

/// <summary>Modell zum Rechnen: ohne Submodelle, Parameter schon berechnet.</summary>
public sealed class SimModel
{
    public double StopTime { get; set; }
    public double Step { get; set; }
    public string? Solver { get; set; }
    public SimBlockInstance[] Blocks { get; set; } = [];
    public SimLine[] Lines { get; set; } = [];
}
public sealed class SimBlockInstance
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public Dictionary<string, double> P { get; set; } = new();
    public Dictionary<string, double[]> V { get; set; } = new();
}
public sealed class SimEnd { public string Block { get; set; } = ""; public int Port { get; set; } }
public sealed class SimLine { public SimEnd From { get; set; } = new(); public SimEnd To { get; set; } = new(); }

/// <summary>Verbundenes Gerät oder eine Aufzeichnung davon. null: kein Messwert für diesen Pin.</summary>
public interface IHardware { double? Read(int pin, double t); }

/// <summary>Was ein Block beim Rechnen sieht. Felder statt Eigenschaften: schneller im WASM-Interpreter. Nur lesen, außer Y, X und Dx.</summary>
public sealed class Ctx
{
    public string Id = "";
    public double T;
    /// <summary>Schrittweite des Solvers</summary>
    public double H;
    /// <summary>Hauptschritt (true) oder Zwischenstufe des Solvers (false)</summary>
    public bool Major;
    public double[] U = [];
    public double[] Y = [];
    internal double[] xs = [], dxs = [];
    internal int xOff, nx;
    /// <summary>Kontinuierliche Zustände (in Init: Anfangswerte schreiben)</summary>
    public Span<double> X => xs.AsSpan(xOff, nx);
    public Span<double> Dx => dxs.AsSpan(xOff, nx);
    public Resolved R = new();
    public double P(string name) => R[name];
    public double[] V(string name) => R.V.TryGetValue(name, out var v) ? v : [];
    public IHardware? Hw;
}

/// <summary>Ein Blocktyp beim Rechnen. Eine Instanz je Block im Diagramm; Felder sind der Speicher des Blocks.</summary>
public abstract class SimBlock
{
    public virtual int Inputs(Resolved r) => 1;
    public virtual int Outputs(Resolved r) => 1;
    public virtual int States(Resolved r) => 0;
    /// <summary>y hängt direkt von u ab (Reihenfolge, algebraische Schleifen)</summary>
    public virtual bool Feedthrough(Resolved r) => true;
    /// <summary>Eingang 0 aufzeichnen</summary>
    public virtual bool Record => false;
    /// <summary>Parameter in Felder übernehmen: vor Init und nach jedem Tune. Schneller als Ctx.P im WASM-Interpreter.</summary>
    public virtual void Bind(Resolved r) { }
    public virtual void Init(Ctx c) { }
    public abstract void Output(Ctx c);
    public virtual void Update(Ctx c) { }
    public virtual void Derivative(Ctx c) { }

    private static readonly Dictionary<Type, (bool, bool)> Overrides = new();
    internal (bool update, bool derivative) Has()
    {
        var t = GetType();
        lock (Overrides)
        {
            if (Overrides.TryGetValue(t, out var h)) return h;
            bool Own(string name) => t.GetMethod(name, [typeof(Ctx)])!.DeclaringType != typeof(SimBlock);
            return Overrides[t] = (Own(nameof(Update)), Own(nameof(Derivative)));
        }
    }
}

public sealed class SimNode
{
    public required string Id;
    public required string Type;
    public required SimBlock Block;
    public required Resolved R;
    public required double[] U;
    public required double[] Y;
    public int XOff;
    public int Nx;
    public bool Ft;
    public bool HasUpdate;
    public bool HasDerivative;
    public SimNode?[] SrcNode = [];
    public int[] SrcPort = [];
    internal readonly Ctx C = new();
}

/// <summary>Ergebnis; wächst bei schrittweiser Rechnung mit.</summary>
public sealed class SimResult
{
    public List<double> T { get; } = new();
    /// <summary>Scopes in Reihenfolge der Blöcke, je Eingang eine Reihe</summary>
    public List<(string Id, List<double>[] Channels)> Scopes { get; } = new();
    /// <summary>Aufgezeichnete Signale (To Workspace, Anzeigen, Hardware-Ausgänge)</summary>
    public List<(string Id, List<double> Y)> Recorded { get; } = new();
    /// <summary>Ausgänge aller Blöcke im Schritt probe</summary>
    public Dictionary<string, double[]>? Probe { get; set; }
}

public sealed class Simulator
{
    public IReadOnlyList<SimNode> Nodes => nodes;
    /// <summary>Reihenfolge der Ausführung</summary>
    public IReadOnlyList<SimNode> Order { get; }
    public IHardware? Hardware { get; set; }
    public SimResult Result { get; } = new();

    private readonly List<SimNode> nodes = new();
    private readonly SimNode[] order, withUpdate, withDerivative, scopes, recorders, stale;
    private readonly SimModel model;
    private readonly int nx;
    private readonly double h;
    private readonly int steps;
    private readonly int? probe;
    private double[] x, k1 = [], k2 = [], k3 = [], k4 = [], tmp = [], stage = [];
    private readonly double[][] heldU, heldY;
    private readonly double[] none;
    private int k = -1;
    private bool finished;

    /// <param name="create">Blocktyp nach Name, null: unbekannt (Library.Create)</param>
    public Simulator(SimModel model, Func<string, SimBlock?> create, int? probe = null)
    {
        this.model = model;
        this.probe = probe;
        if (!(model.Step > 0) || !(model.StopTime > 0)) throw new SimulationException("Stoppzeit und Schrittweite müssen größer als 0 sein");
        if (model.StopTime / model.Step > 5e6) throw new SimulationException("Zu viele Schritte (über 5 Millionen): Schrittweite vergrößern");
        h = model.Step;
        var map = new Dictionary<string, SimNode>();
        foreach (var b in model.Blocks)
        {
            var block = create(b.Type) ?? throw new SimulationException($"Unbekannter Blocktyp {b.Type}", b.Id);
            var r = new Resolved(b.P, b.V);
            int ni, no, n;
            bool ft;
            try { ni = block.Inputs(r); no = block.Outputs(r); n = block.States(r); ft = block.Feedthrough(r); }
            catch (Exception e) when (e is not SimulationException) { throw new SimulationException($"{b.Id}: {e.Message}", b.Id); }
            var (upd, der) = block.Has();
            var node = new SimNode
            {
                Id = b.Id, Type = b.Type, Block = block, R = r, U = new double[ni], Y = new double[no], XOff = nx, Nx = n, Ft = ft,
                HasUpdate = upd, HasDerivative = der, SrcNode = new SimNode?[ni], SrcPort = new int[ni],
            };
            node.C.Id = b.Id; node.C.U = node.U; node.C.Y = node.Y; node.C.R = r; node.C.xOff = nx; node.C.nx = n; node.C.H = h;
            nx += n;
            block.Bind(r);
            map[b.Id] = node;
            nodes.Add(node);
        }
        foreach (var l in model.Lines)
        {
            if (map.TryGetValue(l.To.Block, out var to) && map.TryGetValue(l.From.Block, out var from)
                && l.To.Port >= 0 && l.To.Port < to.SrcNode.Length && l.From.Port >= 0 && l.From.Port < from.Y.Length)
            { to.SrcNode[l.To.Port] = from; to.SrcPort[l.To.Port] = l.From.Port; }
        }
        order = Sort();
        Order = order;
        withUpdate = order.Where(n => n.HasUpdate).ToArray();
        withDerivative = nodes.Where(n => n.HasDerivative).ToArray();
        stale = nodes.Where(n => !n.Ft).ToArray();
        scopes = nodes.Where(n => n.Type == "Scope").ToArray();
        recorders = nodes.Where(n => n.Block.Record).ToArray();
        x = new double[nx];
        none = new double[nx];
        heldU = withUpdate.Select(n => new double[n.U.Length]).ToArray();
        heldY = withUpdate.Select(n => new double[n.Y.Length]).ToArray();
        steps = (int)JsRound(model.StopTime / h);
    }

    private SimNode[] Sort()
    {
        var output = new List<SimNode>();
        var state = new Dictionary<SimNode, int>();
        void Visit(SimNode n, List<SimNode> path)
        {
            state.TryGetValue(n, out var s);
            if (s == 2) return;
            if (s == 1)
            {
                var loop = string.Join(" → ", path.Skip(path.IndexOf(n)).Select(x => x.Id));
                throw new SimulationException($"Algebraische Schleife: {loop} → {n.Id}. Einen Block mit Zustand (Integrator, PT1, Verzögerung …) einfügen.", n.Id);
            }
            state[n] = 1;
            if (n.Ft) foreach (var src in n.SrcNode) if (src != null) Visit(src, [.. path, n]);
            state[n] = 2;
            output.Add(n);
        }
        foreach (var n in nodes) Visit(n, []);
        return output.ToArray();
    }

    private static void Call(SimNode n, Action<Ctx> f)
    {
        try { f(n.C); }
        catch (SimulationException) { throw; }
        catch (Exception e) { throw new SimulationException($"{n.Id}: {e.Message}", n.Id); }
    }

    private void Prepare(SimNode n, double t, double[] xs, double[] dxs, bool major)
    {
        var c = n.C;
        c.T = t; c.xs = xs; c.dxs = dxs; c.Major = major; c.Hw = Hardware;
    }

    private static void Inputs(SimNode n)
    {
        var u = n.U;
        for (var i = 0; i < u.Length; i++) { var s = n.SrcNode[i]; u[i] = s != null ? s.Y[n.SrcPort[i]] : 0; }
    }

    private void Outputs(double t, double[] xs, double[] dxs, bool major)
    {
        SimNode? current = null;
        try
        {
            foreach (var n in order)
            {
                current = n;
                Inputs(n);
                Prepare(n, t, xs, dxs, major);
                n.Block.Output(n.C);
            }
        }
        catch (Exception e) when (e is not SimulationException) { throw new SimulationException($"{current!.Id}: {e.Message}", current.Id); }
        // Blöcke ohne Durchgriff wurden evtl. vor ihren Quellen ausgewertet: Eingänge für
        // Derivative()/Update() auf den aktuellen Stand bringen. (Bei den anderen sind sie es schon.)
        foreach (var n in stale) Inputs(n);
    }

    private void Deriv(double t, double[] xs, double[] dx)
    {
        Array.Clear(dx);
        Outputs(t, xs, dx, false);
        SimNode? current = null;
        try
        {
            foreach (var n in withDerivative)
            {
                current = n;
                Prepare(n, t, xs, dx, false);
                n.Block.Derivative(n.C);
            }
        }
        catch (Exception e) when (e is not SimulationException) { throw new SimulationException($"{current!.Id}: {e.Message}", current.Id); }
    }

    /// <summary>Ganzes Modell rechnen.</summary>
    public SimResult Run()
    {
        while (Advance()) { }
        return Result;
    }

    /// <summary>Einstellbare Parameter eines laufenden Modells ändern (wie tune() in TypeScript: alle Skalare).</summary>
    public void Tune(SimModel m)
    {
        var byId = nodes.ToDictionary(n => n.Id);
        foreach (var b in m.Blocks)
            if (byId.TryGetValue(b.Id, out var n)) { foreach (var (k, v) in b.P) n.R.Set(k, v); n.Block.Bind(n.R); }
    }

    /// <summary>Gerechnete Schritte (Länge von Result.T)</summary>
    public int Count => Result.T.Count;
    public bool Done => finished;

    /// <summary>Ein Zeitschritt; false, wenn das Modell zu Ende ist.</summary>
    public bool Advance()
    {
        if (finished) return false;
        if (k < 0)
        {
            foreach (var n in nodes)
            {
                Prepare(n, 0, x, none, true);
                Call(n, n.Block.Init);
            }
            foreach (var s in scopes)
            {
                var last = 0;
                for (var i = 0; i < s.SrcNode.Length; i++) if (s.SrcNode[i] != null) last = i + 1;
                Result.Scopes.Add((s.Id, Enumerable.Range(0, Math.Max(1, last)).Select(_ => new List<double>(steps + 1)).ToArray()));
            }
            foreach (var n in recorders) Result.Recorded.Add((n.Id, new List<double>(steps + 1)));
            k = 0;
            Record(0);
            return true;
        }
        if (k >= steps) { finished = true; return false; }
        var t = k * h;
        // Eingänge/Ausgänge des Hauptschritts merken: Update() läuft erst nach der Integration,
        // damit die Zwischenstufen noch die alten diskreten Werte sehen (wie in Simulink).
        for (var i = 0; i < withUpdate.Length; i++) { var n = withUpdate[i]; n.U.CopyTo(heldU[i], 0); n.Y.CopyTo(heldY[i], 0); }
        if (nx > 0) Integrate(t);
        for (var i = 0; i < withUpdate.Length; i++)
        {
            var n = withUpdate[i];
            heldU[i].CopyTo(n.U, 0); heldY[i].CopyTo(n.Y, 0);
            Prepare(n, t, x, none, true);
            Call(n, n.Block.Update);
        }
        k++;
        Record(k);
        return true;
    }

    private void Record(int step)
    {
        var t = step * h;
        Outputs(t, x, none, true);
        Result.T.Add(t);
        for (var i = 0; i < scopes.Length; i++)
        {
            var s = scopes[i];
            var ch = Result.Scopes[i].Channels;
            for (var j = 0; j < ch.Length; j++) ch[j].Add(j < s.U.Length ? s.U[j] : double.NaN);
        }
        for (var i = 0; i < recorders.Length; i++) Result.Recorded[i].Y.Add(recorders[i].U.Length > 0 ? recorders[i].U[0] : double.NaN);
        if (step == probe) Result.Probe = nodes.ToDictionary(n => n.Id, n => (double[])n.Y.Clone());
    }

    private void Integrate(double t)
    {
        if (k1.Length != nx) { k1 = new double[nx]; k2 = new double[nx]; k3 = new double[nx]; k4 = new double[nx]; tmp = new double[nx]; stage = new double[nx]; }
        Deriv(t, x, k1);
        // Die Zwischenstufen bekommen jedes Mal ein neues Feld: Blöcke dürfen x in Hauptschritten ändern, und das soll
        // nur den Zustand treffen, nicht die Stufen. Zwei Felder reichen, weil eine Stufe nur die vorige braucht.
        double[] At(double f, double[] kk)
        {
            (tmp, stage) = (stage, tmp);
            var r = stage;
            for (var i = 0; i < nx; i++) r[i] = x[i] + f * h * kk[i];
            return r;
        }
        var next = new double[nx];
        if (model.Solver == "euler") { for (var i = 0; i < nx; i++) next[i] = x[i] + h * k1[i]; }
        else if (model.Solver == "heun")
        {
            Deriv(t + h, At(1, k1), k2);
            for (var i = 0; i < nx; i++) next[i] = x[i] + h / 2 * (k1[i] + k2[i]);
        }
        else
        {
            Deriv(t + h / 2, At(0.5, k1), k2);
            Deriv(t + h / 2, At(0.5, k2), k3);
            Deriv(t + h, At(1, k3), k4);
            for (var i = 0; i < nx; i++) next[i] = x[i] + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
        }
        x = next;
        for (var i = 0; i < nx; i++)
            if (!double.IsFinite(x[i]))
                throw new SimulationException($"Zustand divergiert bei t = {(t + h).ToString("F4", CultureInfo.InvariantCulture)} s (Schrittweite zu groß oder instabiles System?)");
    }

    /// <summary>Math.round aus JavaScript (halbe Werte nach oben)</summary>
    public static double JsRound(double v) => Math.Floor(v + 0.5);
}
