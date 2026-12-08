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
    /// <summary>Textparameter (SimBlockInstance.S)</summary>
    public Dictionary<string, string> S { get; init; } = new();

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
    /// <summary>ode45: relative und absolute Toleranz des Fehlers je Zustand (wie RelTol und AbsTol in MATLAB, Vorgabe 1e-3 und RelTol/1000)</summary>
    public double? RelTol { get; set; }
    public double? AbsTol { get; set; }
    /// <summary>ode45: größte Schrittweite (wie MaxStep in MATLAB), Vorgabe: die Schrittweite des Rasters</summary>
    public double? MaxStep { get; set; }
    /// <summary>ode45: Nulldurchgänge (Schalten von Relais, Begrenzung, Schalter) genau orten (Vorgabe: ja, wie Simulink)</summary>
    public bool? ZeroCrossing { get; set; }
    /// <summary>Anfangszustand (SimState als JSON): Der Lauf beginnt mit Zeit, Zuständen und Speicher daraus und rechnet bis StopTime weiter</summary>
    public string? InitialState { get; set; }
    /// <summary>Endzustand mitliefern (SimState, wie „Final states“ in Simulink)</summary>
    public bool? SaveFinalState { get; set; }
    public SimBlockInstance[] Blocks { get; set; } = [];
    public SimLine[] Lines { get; set; } = [];
}
public sealed class SimBlockInstance
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public Dictionary<string, double> P { get; set; } = new();
    public Dictionary<string, double[]> V { get; set; } = new();
    /// <summary>Textparameter, die der Kern braucht (Code der C#-Funktion)</summary>
    public Dictionary<string, string> S { get; set; } = new();
    /// <summary>Einstellbare Parameter, die als zusätzliche Eingänge herausgeführt sind (nach den eigenen Eingängen, in dieser Reihenfolge)</summary>
    public string[] Ports { get; set; } = [];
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
    /// <summary>Ereignis: ode45 hat einen Nulldurchgang geortet und endet den Schritt dort; Blöcke stellen ihren Modus um</summary>
    public bool Event;
    /// <summary>Nulldurchgänge sind an (ode45): Blöcke halten ihren Modus in Zwischenstufen, damit die Ableitung glatt bleibt</summary>
    public bool HoldModes;
    /// <summary>Modus (Begrenzung aktiv, Schalterstellung) jetzt neu bestimmen</summary>
    public bool ModeUpdate => Major || Event || !HoldModes;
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
    public string S(string name) => R.S.TryGetValue(name, out var v) ? v : "";
    public IHardware? Hw;
    /// <summary>CAN-Bus des Laufs (Simulation/CanBlocks.cs)</summary>
    public CanBus? Can;
}

/// <summary>Ein Blocktyp beim Rechnen. Eine Instanz je Block im Diagramm; Felder sind der Speicher des Blocks.</summary>
public abstract class SimBlock
{
    public virtual int Inputs(Resolved r) => 1;
    public virtual int Outputs(Resolved r) => 1;
    public virtual int States(Resolved r) => 0;
    /// <summary>y hängt direkt von u ab (Reihenfolge, algebraische Schleifen)</summary>
    public virtual bool Feedthrough(Resolved r) => true;
    /// <summary>Nächste bekannte Unstetigkeit nach t (Sprung, Flanke): ode45 rechnet bis genau dorthin und nicht darüber hinweg</summary>
    public virtual double NextBreak(Resolved r, double t) => double.PositiveInfinity;
    /// <summary>Anzahl der Nulldurchgangssignale (ode45 ortet ihren Vorzeichenwechsel; ≥ 0 zählt als positiv)</summary>
    public virtual int ZeroCrossings(Resolved r) => 0;
    /// <summary>Nulldurchgangssignale aus den Eingängen in c.U und dem gehaltenen Modus</summary>
    public virtual void ZcSignals(Ctx c, Span<double> z) { }
    /// <summary>Eingang 0 aufzeichnen (oder, was Recorded daraus macht)</summary>
    public virtual bool Record => false;
    /// <summary>Aufgezeichneter Wert aus den Eingängen im Hauptschritt bei t</summary>
    public virtual double Recorded(double[] u, double t) => u.Length > 0 ? u[0] : double.NaN;
    /// <summary>
    /// Breiten der Ausgänge aus den Breiten der Eingänge (Vektorsignale), nur bei Blöcken, die selbst mit Vektoren umgehen
    /// (Mux, Demux, Scope). null: elementweise. Dann rechnet der Kern den Block für jedes Element mit einer eigenen Instanz
    /// (eigener Speicher, eigene Zustände); Eingänge der Breite 1 gelten für alle Elemente.
    /// </summary>
    public virtual int[]? Widths(Resolved r, int[] inputs) => null;
    /// <summary>Nur skalare Signale (Anzeigen, To Workspace, Hardware)</summary>
    public virtual bool ScalarOnly => false;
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
    /// <summary>Breite je Eingang und je Ausgang; Lage der Ports in U und Y</summary>
    public int[] InW = [], OutW = [], UOff = [], YOff = [];
    /// <summary>Index in Y der Quelle je Eingang</summary>
    internal int[] SrcIdx = [];
    /// <summary>Alle Eingänge skalar: U[i] gehört zu Eingang i</summary>
    internal bool Flat = true;
    /// <summary>Elementweise gerechnet: eine Instanz je Element (Lanes[0] ist Block)</summary>
    public int LaneCount = 1;
    internal SimBlock[] Lanes = [];
    internal Ctx[] LaneCtx = [];
    internal int Ni, No;
    /// <summary>Parameter als Eingang: Namen, erster dieser Eingänge, zuletzt übernommene Werte</summary>
    internal string[] PortNames = [];
    internal int PortBase;
    internal double[] PortLast = [];
    internal readonly Ctx C = new();
    /// <summary>Linearisieren: Störungen auf Ausgängen dieses Blocks (sonst null)</summary>
    internal Injection[]? Inj;
}

/// <summary>Linearisieren: Ausgang Y[Index] wird zu (Replace ? Base : Y[Index]) + Value</summary>
internal sealed class Injection
{
    public int Index;
    public bool Replace;
    public double Base, Value;
}

/// <summary>Block mit Totzeit: Linearize schneidet ihn auf und schließt ihn danach exakt oder mit Padé</summary>
public interface IDelayBlock
{
    /// <summary>Totzeit in s (0: keine)</summary>
    double Delay { get; }
    /// <summary>Signal vor der Totzeit (nach Outputs)</summary>
    double Undelayed(Ctx c);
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
    /// <summary>ode45: angenommene und verworfene Integrationsschritte, kleinster Schritt</summary>
    public int Accepted { get; set; }
    public int Rejected { get; set; }
    public double MinStep { get; set; } = double.PositiveInfinity;
    /// <summary>ode45: geortete Nulldurchgänge</summary>
    public int ZeroCrossings { get; set; }
}

public sealed partial class Simulator
{
    public IReadOnlyList<SimNode> Nodes => nodes;
    /// <summary>Reihenfolge der Ausführung</summary>
    public IReadOnlyList<SimNode> Order { get; }
    public IHardware? Hardware { get; set; }
    /// <summary>CAN-Bus des Laufs: neueste Botschaft je Kennung, gesendete Botschaften (CanBlocks.cs)</summary>
    public CanBus Can { get; set; } = new();
    public SimResult Result { get; } = new();

    private readonly List<SimNode> nodes = new();
    private readonly SimNode[] order, withUpdate, withDerivative, scopes, recorders, stale;
    /// <summary>Blöcke mit bekannten Unstetigkeiten (Quellen ohne Eingang): Haltepunkte für ode45</summary>
    private SimNode[] breaks = [];
    /// <summary>Blöcke mit Nulldurchgangssignalen (nur ode45, nur skalare Blöcke), Lage ihrer Signale in z</summary>
    private readonly SimNode[] zcNodes = [];
    private readonly int[] zcOff = [], zcLen = [];
    private readonly int nz;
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
    /// <summary>Stellen der Blöcke Trigger Stop unter den aufgezeichneten: Steht dort 1, ist der Lauf zu Ende</summary>
    private readonly int[] stops;

    /// <param name="create">Blocktyp nach Name, null: unbekannt (Library.Create)</param>
    public Simulator(SimModel model, Func<string, SimBlock?> create, int? probe = null)
    {
        // Mehrkörpersysteme und physikalische Netze werden zu je einem Block (Multibody.cs, Physical.cs)
        (model, create) = MultibodyBlock.Rewrite(model, create);
        (model, create) = NetworkBlock.Rewrite(model, create);
        this.model = model;
        this.probe = probe;
        if (!(model.Step > 0) || !(model.StopTime > 0)) throw new SimulationException("Stoppzeit und Schrittweite müssen größer als 0 sein");
        if (!Endless && model.StopTime / model.Step > 5e6) throw new SimulationException("Zu viele Schritte (über 5 Millionen): Schrittweite vergrößern");
        h = model.Step;
        var map = new Dictionary<string, SimNode>();
        foreach (var b in model.Blocks)
        {
            var block = create(b.Type) ?? throw new SimulationException($"Unbekannter Blocktyp {b.Type}", b.Id);
            var r = new Resolved(b.P, b.V) { S = b.S ?? new() };
            int ni, no, n;
            bool ft;
            try { ni = block.Inputs(r); no = block.Outputs(r); n = block.States(r); ft = block.Feedthrough(r); }
            catch (Exception e) when (e is not SimulationException) { throw new SimulationException($"{b.Id}: {e.Message}", b.Id); }
            var (upd, der) = block.Has();
            var ports = b.Ports ?? [];
            var node = new SimNode
            {
                Id = b.Id, Type = b.Type, Block = block, R = r, U = [], Y = [], Nx = n, Ft = ft, Ni = ni + ports.Length, No = no,
                HasUpdate = upd, HasDerivative = der, SrcNode = new SimNode?[ni + ports.Length], SrcPort = new int[ni + ports.Length],
                PortNames = ports, PortBase = ni, PortLast = ports.Select(k => r[k]).ToArray(),
            };
            map[b.Id] = node;
            nodes.Add(node);
        }
        foreach (var l in model.Lines)
        {
            if (map.TryGetValue(l.To.Block, out var to) && map.TryGetValue(l.From.Block, out var from)
                && l.To.Port >= 0 && l.To.Port < to.SrcNode.Length && l.From.Port >= 0 && l.From.Port < from.No)
            { to.SrcNode[l.To.Port] = from; to.SrcPort[l.To.Port] = l.From.Port; }
        }
        breaks = nodes.Where(n => n.Block is StepBlock or Ramp or Pulse).ToArray();
        Widths();
        foreach (var node in nodes)
        {
            node.UOff = Offsets(node.InW); node.YOff = Offsets(node.OutW);
            node.U = new double[node.InW.Sum()]; node.Y = new double[node.OutW.Sum()];
            node.Flat = node.InW.All(w => w == 1);
            var lanes = node.LaneCount;
            node.Lanes = new SimBlock[lanes];
            node.LaneCtx = new Ctx[lanes];
            node.Lanes[0] = node.Block;
            for (var j = 1; j < lanes; j++) node.Lanes[j] = create(node.Type)!;
            for (var j = 0; j < lanes; j++)
            {
                var c = lanes == 1 ? node.C : j == 0 ? node.C : new Ctx();
                c.Id = node.Id; c.R = node.R; c.H = h; c.xOff = nx + j * node.Nx; c.nx = node.Nx;
                c.U = lanes == 1 ? node.U : new double[node.Ni];
                c.Y = lanes == 1 ? node.Y : new double[node.No];
                node.LaneCtx[j] = c;
                node.Lanes[j].Bind(node.R);
            }
            node.XOff = nx;
            node.Nx *= lanes;
            nx += node.Nx;
        }
        foreach (var node in nodes)
        {
            node.SrcIdx = new int[node.Ni];
            for (var i = 0; i < node.Ni; i++) if (node.SrcNode[i] is { } src) node.SrcIdx[i] = src.YOff[node.SrcPort[i]];
        }
        order = Sort();
        Order = order;
        withUpdate = order.Where(n => n.HasUpdate).ToArray();
        withDerivative = nodes.Where(n => n.HasDerivative).ToArray();
        stale = nodes.Where(n => !n.Ft).ToArray();
        scopes = nodes.Where(n => n.Type is "Scope" or "XYGraph").ToArray();
        recorders = nodes.Where(n => n.Block.Record).ToArray();
        stops = recorders.Select((n, i) => (n, i)).Where(p => p.n.Block is TriggerStop).Select(p => p.i).ToArray();
        x = new double[nx];
        none = new double[nx];
        heldU = withUpdate.Select(n => new double[n.U.Length]).ToArray();
        heldY = withUpdate.Select(n => new double[n.Y.Length]).ToArray();
        steps = Endless ? int.MaxValue : (int)JsRound(model.StopTime / h);
        if (model.Solver == "ode45" && model.ZeroCrossing != false)
        {
            var zc = nodes.Where(n => n.LaneCount == 1).Select(n => (n, k: n.Block.ZeroCrossings(n.R))).Where(p => p.k > 0).ToArray();
            zcNodes = zc.Select(p => p.n).ToArray();
            zcLen = zc.Select(p => p.k).ToArray();
            zcOff = new int[zcLen.Length];
            for (var i = 0; i < zcLen.Length; i++) { zcOff[i] = nz; nz += zcLen[i]; }
            foreach (var n in zcNodes) n.C.HoldModes = true;
        }
    }

    /// <summary>Stoppzeit inf: läuft, bis jemand anhält (Echtzeit, Gerät)</summary>
    public bool Endless => double.IsPositiveInfinity(model.StopTime);
    /// <summary>Platz, der für die Ergebnisse vorab angelegt wird</summary>
    private int Capacity => steps < 65535 ? steps + 1 : 65536;

    /// <summary>Verwirft die bisherigen Ergebnisse (Echtzeit: Sie sind schon abgeholt), gerechnet wird weiter</summary>
    public void Discard()
    {
        Result.T.Clear();
        foreach (var (_, ch) in Result.Scopes) foreach (var y in ch) y.Clear();
        foreach (var (_, y) in Result.Recorded) y.Clear();
    }

    private static int[] Offsets(int[] widths)
    {
        var o = new int[widths.Length];
        for (int i = 0, k = 0; i < widths.Length; k += widths[i], i++) o[i] = k;
        return o;
    }

    /// <summary>
    /// Signalbreiten: Jeder Ausgang beginnt mit 1, dann so lange von den Quellen her neu berechnen, bis sich nichts mehr
    /// ändert (Rückführungen brauchen mehrere Runden). Fehler meldet erst die letzte, ruhige Runde.
    /// </summary>
    private void Widths()
    {
        foreach (var n in nodes) { n.OutW = Enumerable.Repeat(1, n.No).ToArray(); n.InW = Enumerable.Repeat(1, n.Ni).ToArray(); }
        for (var round = 0; ; round++)
        {
            var changed = false;
            foreach (var n in nodes)
            {
                for (var i = 0; i < n.Ni; i++) n.InW[i] = n.SrcNode[i] is { } s ? s.OutW[n.SrcPort[i]] : 1;
                var o = OutWidths(n, false);
                if (!o.AsSpan().SequenceEqual(n.OutW)) { n.OutW = o; changed = true; }
            }
            if (!changed) break;
            if (round > nodes.Count + 2) throw new SimulationException("Signalbreite wächst in einer Rückführung immer weiter (Mux in einer Schleife?)");
        }
        foreach (var n in nodes)
        {
            OutWidths(n, true);
            for (var j = 0; j < n.PortNames.Length; j++)
                if (n.InW[n.PortBase + j] != 1) throw new SimulationException($"{n.Id}: Der Eingang für {n.PortNames[j]} braucht ein skalares Signal (Breite {n.InW[n.PortBase + j]})", n.Id);
        }
    }

    /// <summary>Breiten der Ausgänge eines Blocks; strict: Fehler melden und LaneCount setzen</summary>
    private static int[] OutWidths(SimNode n, bool strict)
    {
        int[]? own;
        try { own = n.Block.Widths(n.R, n.InW); }
        catch (Exception e) when (!strict) { _ = e; own = Enumerable.Repeat(1, n.No).ToArray(); }
        catch (Exception e) when (e is not SimulationException) { throw new SimulationException($"{n.Id}: {e.Message}", n.Id); }
        if (own != null) return own;
        var w = 1;
        for (var i = 0; i < n.Ni; i++)
        {
            var v = n.InW[i];
            if (v == 1 || v == w) continue;
            if (w != 1 && strict)
                throw new SimulationException($"{n.Id}: Die Eingänge haben verschiedene Signalbreiten ({w} und {v}). Elementweise geht nur gleich breit oder skalar.", n.Id);
            w = Math.Max(w, v);
        }
        if (strict)
        {
            if (w > 1 && n.Block.ScalarOnly)
                throw new SimulationException($"{n.Id}: erwartet ein skalares Signal, bekommt eines der Breite {w}. Einen Demux davor einsetzen.", n.Id);
            n.LaneCount = w;
        }
        return Enumerable.Repeat(w, n.No).ToArray();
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

    private static void Call(SimNode n, Phase p)
    {
        try { Run(n, p); }
        catch (SimulationException) { throw; }
        catch (Exception e) { throw new SimulationException($"{n.Id}: {e.Message}", n.Id); }
    }

    private void Prepare(SimNode n, double t, double[] xs, double[] dxs, bool major)
    {
        var c = n.C;
        c.T = t; c.xs = xs; c.dxs = dxs; c.Major = major; c.Hw = Hardware; c.Can = Can;
        if (n.LaneCount > 1) foreach (var l in n.LaneCtx) { l.T = t; l.xs = xs; l.dxs = dxs; l.Major = major; l.Hw = Hardware; l.Can = Can; }
    }

    /// <summary>Element j der Eingänge und Ausgänge in den Kontext der Instanz j (elementweise Blöcke)</summary>
    private static void Load(SimNode n, int j)
    {
        var c = n.LaneCtx[j];
        for (var i = 0; i < n.Ni; i++) c.U[i] = n.U[n.UOff[i] + (n.InW[i] == 1 ? 0 : j)];
        for (var o = 0; o < n.No; o++) c.Y[o] = n.Y[n.YOff[o] + j];
    }
    private static void Store(SimNode n, int j)
    {
        var c = n.LaneCtx[j];
        for (var o = 0; o < n.No; o++) n.Y[n.YOff[o] + j] = c.Y[o];
    }
    private enum Phase { Init, Output, Update, Derivative }
    /// <summary>Ruft den Block auf, bei elementweisen Blöcken jede Instanz mit ihrem Element.</summary>
    private static void Run(SimNode n, Phase p)
    {
        if (n.LaneCount == 1) { Invoke(n.Block, n.C, p); return; }
        for (var j = 0; j < n.LaneCount; j++) { Load(n, j); Invoke(n.Lanes[j], n.LaneCtx[j], p); Store(n, j); }
    }
    private static void Invoke(SimBlock b, Ctx c, Phase p)
    {
        switch (p)
        {
            case Phase.Init: b.Init(c); break;
            case Phase.Output: b.Output(c); break;
            case Phase.Update: b.Update(c); break;
            default: b.Derivative(c); break;
        }
    }

    private static void Inputs(SimNode n)
    {
        var u = n.U;
        var src = n.SrcNode;
        var idx = n.SrcIdx;
        if (n.Flat) { for (var i = 0; i < u.Length; i++) { var s = src[i]; u[i] = s != null ? s.Y[idx[i]] : 0; } return; }
        for (var i = 0; i < src.Length; i++)
        {
            var s = src[i];
            if (s != null) Array.Copy(s.Y, idx[i], u, n.UOff[i], n.InW[i]);
            else u[n.UOff[i]] = 0;
        }
    }

    /// <summary>Parameter, die als Eingang herausgeführt sind: wie Tune mit dem Wert am Eingang, nur wenn er sich geändert hat</summary>
    private static void ApplyPorts(SimNode n)
    {
        var changed = false;
        for (var j = 0; j < n.PortNames.Length; j++)
        {
            var v = n.U[n.UOff[n.PortBase + j]];
            if (v == n.PortLast[j]) continue;
            n.PortLast[j] = v;
            n.R.Set(n.PortNames[j], v);
            changed = true;
        }
        if (changed) foreach (var l in n.Lanes) l.Bind(n.R);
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
                if (n.PortNames.Length > 0) ApplyPorts(n);
                Prepare(n, t, xs, dxs, major);
                if (n.LaneCount == 1) n.Block.Output(n.C); else Run(n, Phase.Output);
                if (n.Inj != null) foreach (var j in n.Inj) n.Y[j.Index] = (j.Replace ? j.Base : n.Y[j.Index]) + j.Value;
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
                if (n.LaneCount == 1) n.Block.Derivative(n.C); else Run(n, Phase.Derivative);
            }
        }
        catch (Exception e) when (e is not SimulationException) { throw new SimulationException($"{current!.Id}: {e.Message}", current.Id); }
    }

    /// <summary>Ganzes Modell rechnen.</summary>
    public SimResult Run()
    {
        if (Endless && stops.Length == 0) throw new SimulationException("Stoppzeit inf geht nur in Echtzeit, auf dem Gerät, beim Aufzeichnen oder mit einem Block Trigger Stop: Der Lauf endet mit Stopp");
        while (Advance())
            if (Endless && k >= 5_000_000) throw new SimulationException($"Trigger Stop hat bis t = {k * h:0.###} s nicht ausgelöst (über 5 Millionen Schritte)");
        return Result;
    }

    /// <summary>Einstellbare Parameter eines laufenden Modells ändern (wie tune() in TypeScript: alle Skalare).</summary>
    public void Tune(SimModel m)
    {
        var byId = nodes.ToDictionary(n => n.Id);
        foreach (var b in m.Blocks)
            if (byId.TryGetValue(b.Id, out var n)) { foreach (var (k, v) in b.P) if (Array.IndexOf(n.PortNames, k) < 0) n.R.Set(k, v); foreach (var l in n.Lanes) l.Bind(n.R); }
    }

    /// <summary>Gerechnete Schritte (Länge von Result.T)</summary>
    public int Count => Result.T.Count;
    public bool Done => finished;
    /// <summary>Das Modell will den Endzustand (SaveFinalState)</summary>
    public bool SavesFinalState => model.SaveFinalState == true;

    /// <summary>Ein Zeitschritt; false, wenn das Modell zu Ende ist.</summary>
    public bool Advance()
    {
        if (finished) return false;
        if (k < 0)
        {
            foreach (var n in nodes)
            {
                Prepare(n, 0, x, none, true);
                Call(n, Phase.Init);
            }
            foreach (var s in scopes)
            {
                // Je Element der angeschlossenen Eingänge ein Kanal (bis zum letzten angeschlossenen)
                var last = 0;
                for (var i = 0; i < s.SrcNode.Length; i++) if (s.SrcNode[i] != null) last = s.UOff[i] + s.InW[i];
                Result.Scopes.Add((s.Id, Enumerable.Range(0, Math.Max(1, last)).Select(_ => new List<double>(Capacity)).ToArray()));
            }
            foreach (var n in recorders) Result.Recorded.Add((n.Id, new List<double>(Capacity)));
            k = 0;
            if (model.InitialState is { Length: > 0 } init) LoadState(SimState.Parse(init));
            Record(k);
            // Simulation beenden kann schon bei t = 0 auslösen
            foreach (var i in stops) if (Result.Recorded[i].Y[^1] == 1) finished = true;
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
            Call(n, Phase.Update);
        }
        k++;
        // Endzustand vor den Ausgaben des letzten Schritts festhalten: Beim Laden rechnet Record sie neu, und Blöcke,
        // die in Output etwas mitzählen, sollen das nicht doppelt tun
        if (model.SaveFinalState == true && (k >= steps || stops.Length > 0)) final = Snapshot();
        Record(k);
        foreach (var i in stops) if (Result.Recorded[i].Y[^1] == 1) finished = true;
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
        for (var i = 0; i < recorders.Length; i++) Result.Recorded[i].Y.Add(recorders[i].Block.Recorded(recorders[i].U, t));
        if (step == probe) Result.Probe = nodes.ToDictionary(n => n.Id, n => (double[])n.Y.Clone());
    }

    private void Integrate(double t)
    {
        if (model.Solver == "ode45") { Ode45(t); return; }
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

    // ---- ode45: Dormand-Prince 5(4) mit Schrittweitensteuerung --------------------------------------------
    // Die Schrittweite des Modells bleibt das Raster für Ausgaben, diskrete Blöcke und Update(); dazwischen wählt der
    // Solver seine Schritte selbst nach dem geschätzten Fehler, kleiner, wo sich viel tut (Sprünge, schnelle Moden).
    // Die Zwischenschritte sind Nebenschritte (Major = false): Speicher der Blöcke ändert sich nur auf dem Raster.
    private static readonly double[][] A =
    [
        [],
        [1.0 / 5],
        [3.0 / 40, 9.0 / 40],
        [44.0 / 45, -56.0 / 15, 32.0 / 9],
        [19372.0 / 6561, -25360.0 / 2187, 64448.0 / 6561, -212.0 / 729],
        [9017.0 / 3168, -355.0 / 33, 46732.0 / 5247, 49.0 / 176, -5103.0 / 18656],
        [35.0 / 384, 0, 500.0 / 1113, 125.0 / 192, -2187.0 / 6784, 11.0 / 84],
    ];
    private static readonly double[] C = [0, 1.0 / 5, 3.0 / 10, 4.0 / 5, 8.0 / 9, 1, 1];
    /// <summary>Differenz der Gewichte 5. und 4. Ordnung: Fehlerschätzung</summary>
    private static readonly double[] E = [71.0 / 57600, 0, -71.0 / 16695, 71.0 / 1920, -17253.0 / 339200, 22.0 / 525, -1.0 / 40];
    private double[][] ks = [];
    /// <summary>Zuletzt gewählter Schritt, Startwert für das nächste Intervall</summary>
    private double hs;

    private void Ode45(double t0)
    {
        if (ks.Length != 7 || ks[0].Length != nx) { ks = Enumerable.Range(0, 7).Select(_ => new double[nx]).ToArray(); stage = new double[nx]; }
        double rel = model.RelTol is > 0 and var r ? r : 1e-3, abs = model.AbsTol is > 0 and var a ? a : rel * 1e-3;
        var end = t0 + h;
        var y = (double[])x.Clone();
        if (!(hs > 0)) hs = h / 4; // erstes Intervall vorsichtig beginnen
        var t = t0;
        var fresh = true; // ks[0] = f(t, y) muss neu berechnet werden
        var ynew = new double[nx];
        var brk = NextBreak(t);
        double[] z0 = new double[nz], z1 = new double[nz], zlo = new double[nz], zhi = new double[nz];
        // Ein Schritt der Länge step von (t, y): ynew, ks[1..6], Nulldurchgangssignale am Ende in z1; Antwort: Fehler (≤ 1: gut)
        double TryStep(double step)
        {
            for (var s = 1; s < 7; s++)
            {
                for (var i = 0; i < nx; i++)
                {
                    var sum = 0.0;
                    for (var j = 0; j < s; j++) sum += A[s][j] * ks[j][i];
                    (s < 6 ? stage : ynew)[i] = y[i] + step * sum;
                }
                // Stufen am Ende eines Schritts, der am Sprung endet, sehen noch den Wert davor (linker Grenzwert)
                var ts = t + C[s] * step;
                if (ts >= brk - 1e-12 * Math.Max(1, Math.Abs(brk))) ts = brk - Math.Max(1e-9 * step, 1e-10 * Math.Max(1, Math.Abs(brk)));
                Deriv(ts, s < 6 ? stage : ynew, ks[s]);
            }
            if (nz > 0) ReadZc(z1);   // die letzte Stufe hat die Ausgänge am Ende des Schritts gerechnet
            var e = 0.0;
            for (var i = 0; i < nx; i++)
            {
                var d = 0.0;
                for (var j = 0; j < 7; j++) d += E[j] * ks[j][i];
                var scale = abs + rel * Math.Max(Math.Abs(y[i]), Math.Abs(ynew[i]));
                e = Math.Max(e, Math.Abs(step * d) / scale);
            }
            return double.IsNaN(e) ? double.PositiveInfinity : e;
        }
        while (t < end - 1e-12 * Math.Max(1, Math.Abs(end)))
        {
            var stop = Math.Min(end, brk); // Unstetigkeit im Intervall: dort einen Schritt enden lassen
            var step = Math.Min(Math.Min(hs, model.MaxStep is > 0 and var max ? max : double.PositiveInfinity), stop - t);
            if (stop - (t + step) < 1e-9 * step) step = stop - t; // nicht mit einem winzigen Rest enden
            if (fresh) { Deriv(t, y, ks[0]); fresh = false; if (nz > 0) ReadZc(z0); }
            var err = TryStep(step);
            // Nulldurchgang im Schritt: Zeitpunkt eingrenzen (Sekante, sicher eingeschlossen) und den Schritt kurz dahinter enden lassen
            var crossed = false;
            if (nz > 0 && err <= 1 && Crossing(z0, z1))
            {
                double lo = 0, hi = step, tol = Math.Max(1e-12 * Math.Max(1, Math.Abs(t)), 1e-9 * h);
                Array.Copy(z0, zlo, nz); Array.Copy(z1, zhi, nz);
                var hiDone = true;
                for (var it = 0; hi - lo > tol && it < 100; it++)
                {
                    var tc = hi;
                    for (var i = 0; i < nz; i++)
                        if ((zlo[i] < 0) != (zhi[i] < 0)) tc = Math.Min(tc, lo + (hi - lo) * zlo[i] / (zlo[i] - zhi[i]));
                    // eingeschlossen bleiben; jeder dritte Versuch halbiert (falls die Sekante nur von einer Seite kommt)
                    tc = it % 3 == 2 ? (lo + hi) / 2 : Math.Clamp(tc, lo + 0.05 * (hi - lo), hi - 0.05 * (hi - lo));
                    err = TryStep(tc);
                    if (Crossing(z0, z1)) { hi = tc; Array.Copy(z1, zhi, nz); hiDone = true; }
                    else { lo = tc; Array.Copy(z1, zlo, nz); hiDone = false; }
                }
                // knapp hinter dem Durchgang enden: Bei einem linearen Signal trifft die Sekante die Nullstelle genau, und Blöcke
                // mit strenger Bedingung (u > Schwelle) schalten erst dahinter
                var past = Math.Min(hi + tol, step);
                if (!hiDone || past != hi) err = TryStep(past);
                step = past;
                crossed = err <= 1;
            }
            if (err <= 1)
            {
                t += step;
                (y, ynew) = (ynew, y);
                (ks[0], ks[6]) = (ks[6], ks[0]); // FSAL: Ableitung am Ende ist die am Anfang des nächsten Schritts
                if (nz > 0) (z0, z1) = (z1, z0);
                Result.Accepted++;
                Result.MinStep = Math.Min(Result.MinStep, step);
                if (!crossed) hs = step * Math.Min(5, Math.Max(0.2, 0.9 * Math.Pow(err, -0.2)));
                if (t >= brk - 1e-12 * Math.Max(1, Math.Abs(brk))) { t = brk; brk = NextBreak(t); fresh = true; } // hinter dem Sprung neu ableiten
                if (crossed)
                {
                    // Ereignis: die Blöcke schalten (Modus nach dem Durchgang), dann mit neuer Ableitung weiter
                    foreach (var n in zcNodes) n.C.Event = true;
                    try { Outputs(t, y, none, false); }
                    finally { foreach (var n in zcNodes) n.C.Event = false; }
                    Result.ZeroCrossings++;
                    fresh = true;
                }
            }
            else
            {
                Result.Rejected++;
                hs = step * Math.Max(0.1, 0.9 * Math.Pow(err, -0.2));
                fresh = false; // ks[0] gilt weiter für t
            }
            if (hs < 1e-12 * Math.Max(1, Math.Abs(t)) || double.IsInfinity(err) && hs < 1e-14)
                throw new SimulationException($"ode45: Schrittweite bei t = {t.ToString("F4", CultureInfo.InvariantCulture)} s zu klein (Unstetigkeit oder sehr steifes System?). Toleranz vergrößern oder einen Solver mit fester Schrittweite wählen.");
        }
        x = y;
        for (var i = 0; i < nx; i++)
            if (!double.IsFinite(x[i]))
                throw new SimulationException($"Zustand divergiert bei t = {end.ToString("F4", CultureInfo.InvariantCulture)} s (Schrittweite zu groß oder instabiles System?)");
    }

    /// <summary>Nulldurchgangssignale aus den Ausgängen, die zuletzt gerechnet wurden</summary>
    private void ReadZc(double[] z)
    {
        for (var i = 0; i < zcNodes.Length; i++) zcNodes[i].Block.ZcSignals(zcNodes[i].C, z.AsSpan(zcOff[i], zcLen[i]));
    }
    private static bool Crossing(double[] a, double[] b)
    {
        for (var i = 0; i < a.Length; i++) if ((a[i] < 0) != (b[i] < 0)) return true;
        return false;
    }

    private double NextBreak(double t)
    {
        var b = double.PositiveInfinity;
        foreach (var n in breaks) b = Math.Min(b, n.Block.NextBreak(n.R, t));
        return b;
    }

    private SimState? final;

    /// <summary>
    /// Zustand nach dem zuletzt gerechneten Schritt (Zeit, kontinuierliche Zustände, Speicher der Blöcke). Mit
    /// SaveFinalState im Modell genau der Stand vor den Ausgaben dieses Schritts, sonst der Stand danach.
    /// </summary>
    public SimState SaveState()
    {
        if (k < 0) throw new SimulationException("Zustand speichern: Der Lauf hat noch nicht begonnen");
        return final is { } f && f.K == k ? f : Snapshot();
    }

    private SimState Snapshot()
    {
        var blocks = new System.Text.Json.Nodes.JsonObject();
        foreach (var n in nodes)
        {
            var lanes = new System.Text.Json.Nodes.JsonArray();
            foreach (var l in n.Lanes) lanes.Add(StateCodec.Save(l));
            blocks[n.Id] = new System.Text.Json.Nodes.JsonObject { ["type"] = n.Type, ["nx"] = n.Nx, ["lanes"] = lanes };
        }
        return new SimState { T = k * h, K = k, H = h, InnerStep = hs, X = (double[])x.Clone(), Blocks = blocks };
    }

    /// <summary>Übernimmt einen gespeicherten Zustand (nach Init, vor dem ersten Schritt); prüft, dass er zum Modell passt</summary>
    private void LoadState(SimState s)
    {
        string Where(double v) => v.ToString("G6", CultureInfo.InvariantCulture);
        if (Math.Abs(s.H - h) > 1e-12 * h) throw new SimulationException($"Anfangszustand: gespeichert mit Schrittweite {Where(s.H)} s, das Modell rechnet mit {Where(h)} s. Die Schrittweite muss gleich sein.");
        if (!Endless && s.K >= steps) throw new SimulationException($"Anfangszustand bei t = {Where(s.T)} s: Die Stoppzeit ({Where(model.StopTime)} s) muss danach liegen. Sie zählt ab 0, nicht ab dem Zustand.");
        if (s.X.Length != nx) throw new SimulationException($"Anfangszustand passt nicht zum Modell: {s.X.Length} kontinuierliche Zustände gespeichert, das Modell hat {nx}");
        foreach (var n in nodes)
        {
            if (s.Blocks[n.Id] is not System.Text.Json.Nodes.JsonObject b)
                throw new SimulationException($"Anfangszustand passt nicht zum Modell: Block {n.Id} fehlt darin", n.Id);
            if ((string?)b["type"] != n.Type || (int?)b["nx"] != n.Nx || b["lanes"] is not System.Text.Json.Nodes.JsonArray lanes || lanes.Count != n.LaneCount)
                throw new SimulationException($"Anfangszustand passt nicht zum Modell: Block {n.Id} ist dort {b["type"]} mit anderen Zuständen", n.Id);
            for (var j = 0; j < n.LaneCount; j++)
            {
                try { StateCodec.Load(n.Lanes[j], (System.Text.Json.Nodes.JsonObject)lanes[j]!); }
                catch (Exception e) when (e is not SimulationException) { throw new SimulationException($"{n.Id}: Zustand lässt sich nicht laden ({e.Message})", n.Id); }
                n.Lanes[j].Bind(n.R);
            }
        }
        var extra = s.Blocks.Select(p => p.Key).Where(id => nodes.All(n => n.Id != id)).ToArray();
        if (extra.Length > 0) throw new SimulationException($"Anfangszustand passt nicht zum Modell: Block {extra[0]} gibt es nicht mehr");
        s.X.CopyTo(x, 0);
        hs = s.InnerStep;
        k = s.K;
    }

    /// <summary>Math.round aus JavaScript (halbe Werte nach oben)</summary>
    public static double JsRound(double v) => Math.Floor(v + 0.5);
}
