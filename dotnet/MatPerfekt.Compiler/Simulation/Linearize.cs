// Linearisieren eines Modells um einen Arbeitspunkt (wie linearize/linmod in Simulink): numerische Jacobi-Matrizen der
// kontinuierlichen Zustände nach zentralen Differenzen. Eingänge sind additive Störungen auf Signalen (bei "offen" ersetzt
// die Störung das Signal: Schleife dort aufgeschnitten), Ausgänge sind gemessene Signale.
// Totzeiten (TransportDelay, PTn mit Resttotzeit) schneidet der Kern auf: Ihr Ausgang wird ein zusätzlicher Eingang w,
// ihr Eingang ein zusätzlicher Ausgang v. Die Skript-API schließt sie danach wieder, exakt (InputDelay) oder mit Padé.
// Zustände von Blöcken, die nicht zwischen Ein- und Ausgängen liegen, fallen weg (wie die Blockreduktion in Simulink).
namespace MatPerfekt.Simulation;

public sealed class LinPoint { public string Block { get; set; } = ""; public int Port { get; set; } public bool Open { get; set; } }
public sealed class LinSpec
{
    public LinPoint[] Inputs { get; set; } = [];
    public LinPoint[] Outputs { get; set; } = [];
    /// <summary>Arbeitspunkt: Zustand der Simulation zu dieser Zeit (0: Anfangswerte)</summary>
    public double T { get; set; }
    /// <summary>Arbeitspunkt aus Findop statt des Zustands zur Zeit T (die Quellen gelten zur Zeit T)</summary>
    public OpPoint? Op { get; set; }
    /// <summary>Statt zu linearisieren: Arbeitspunkt bestimmen (Ergebnis TrimResult)</summary>
    public TrimSpec? Trim { get; set; }
}
public sealed class LinDelay { public string Block { get; set; } = ""; public double Delay { get; set; } }
/// <summary>
/// x' = A x + B [u; w], [y; v] = C x + D [u; w]. u: Eingänge, y: Ausgänge (je wie in LinSpec), w/v: aufgeschnittene Totzeiten
/// (w = Ausgang, v = Eingang der Totzeit j).
/// </summary>
public sealed class LinResult
{
    public double[][] A { get; set; } = [];
    public double[][] B { get; set; } = [];
    public double[][] C { get; set; } = [];
    public double[][] D { get; set; } = [];
    /// <summary>Name je Zustand: Block-ID, bei mehreren Zuständen mit Index ("Strecke[1]")</summary>
    public string[] States { get; set; } = [];
    public LinDelay[] Delays { get; set; } = [];
    /// <summary>Zeit des Arbeitspunkts (auf das Raster der Schrittweite gerundet)</summary>
    public double Time { get; set; }
    /// <summary>Werte der Ausgänge im Arbeitspunkt</summary>
    public double[] Y0 { get; set; } = [];
    /// <summary>Diskrete Blöcke und Speicher, die beim Linearisieren eingefroren bleiben</summary>
    public string[] Frozen { get; set; } = [];
}

public sealed partial class Simulator
{
    public LinResult Linearize(LinSpec spec)
    {
        if (spec.Inputs.Length == 0 || spec.Outputs.Length == 0) throw new SimulationException("Linearisieren: mindestens ein Eingang und ein Ausgang");
        if (!(spec.T >= 0)) throw new SimulationException("Linearisieren: Zeit des Arbeitspunkts muss ≥ 0 sein");
        if (!Endless && spec.T > model.StopTime + 1e-9) throw new SimulationException($"Linearisieren: Arbeitspunkt t = {spec.T} s liegt hinter der Stoppzeit {model.StopTime} s");
        // Bis zum Arbeitspunkt simulieren
        Advance();
        while (k * h < spec.T - 1e-9 * h && Advance()) { }
        var t0 = k * h;
        if (spec.Op != null) ApplyOp(spec.Op, "Linearisieren");

        var byId = nodes.ToDictionary(n => n.Id);
        (SimNode Node, int Index) Signal(LinPoint p, string what)
        {
            if (!byId.TryGetValue(p.Block, out var n))
                throw new SimulationException($"Linearisieren: {what} \"{p.Block}\" gibt es nicht. Blöcke: {string.Join(", ", nodes.Select(x => x.Id))}");
            if (p.Port < 0 || p.Port >= n.No) throw new SimulationException($"Linearisieren: {p.Block} hat keinen Ausgang {p.Port} (Ausgänge 0 bis {n.No - 1})", p.Block);
            if (n.OutW[p.Port] != 1) throw new SimulationException($"Linearisieren: {p.Block} gibt ein Vektorsignal aus. Erst mit Demux aufteilen", p.Block);
            return (n, n.YOff[p.Port]);
        }
        var ins = spec.Inputs.Select(p => Signal(p, "Eingang")).ToArray();
        var outs = spec.Outputs.Select(p => Signal(p, "Ausgang")).ToArray();
        // Nur Totzeiten auf einem Weg vom Eingang zum Ausgang werden aufgeschnitten
        var onPath = Relevant(ins, spec.Inputs, outs, []);
        var delays = nodes.Where(n => n.Block is IDelayBlock d && d.Delay > 0 && onPath.Contains(n)).ToArray();
        foreach (var d in delays) if (d.LaneCount > 1) throw new SimulationException($"Linearisieren: Totzeit in {d.Id} mit Vektorsignal geht nicht", d.Id);

        // Arbeitspunkt: alle Signale ohne Störung
        var dx = new double[nx];
        Deriv(t0, x, dx);
        var x0 = (double[])x.Clone();
        var y0 = outs.Select(o => o.Node.Y[o.Index]).ToArray();
        var cuts = new List<Injection>();
        Injection Cut(SimNode n, int index, bool replace)
        {
            var j = new Injection { Index = index, Replace = replace, Base = n.Y[index] };
            n.Inj = [.. n.Inj ?? [], j];
            cuts.Add(j);
            return j;
        }
        var us = spec.Inputs.Select((p, i) => Cut(ins[i].Node, ins[i].Index, p.Open)).ToArray();
        var ws = delays.Select(d => Cut(d, d.YOff[0], true)).ToArray();
        try
        {
            int nu = us.Length + ws.Length, ny = outs.Length + delays.Length;
            // Nur Zustände zwischen Ein- und Ausgängen
            var keep = Relevant(ins, spec.Inputs, outs, delays);
            var states = new List<(int Index, string Name)>();
            foreach (var n in nodes)
                if (keep.Contains(n))
                    for (var i = 0; i < n.Nx; i++) states.Add((n.XOff + i, n.Nx == 1 ? n.Id : $"{n.Id}[{i}]"));
            int ns = states.Count;

            var fdx = new double[nx];
            var xs = (double[])x0.Clone();
            // f: Ableitungen der behaltenen Zustände, g: Ausgänge und Eingänge der Totzeiten
            (double[] F, double[] G) Eval()
            {
                Deriv(t0, xs, fdx);
                var f = states.Select(s => fdx[s.Index]).ToArray();
                var g = outs.Select(o => o.Node.Y[o.Index]).Concat(delays.Select(d => ((IDelayBlock)d.Block).Undelayed(d.C))).ToArray();
                return (f, g);
            }
            var A = Rect(ns, ns); var B = Rect(ns, nu); var C = Rect(ny, ns); var D = Rect(ny, nu);
            for (var j = 0; j < ns; j++)
            {
                var i = states[j].Index;
                var step = 1e-6 * Math.Max(1, Math.Abs(x0[i]));
                xs[i] = x0[i] + step; var (fp, gp) = Eval();
                xs[i] = x0[i] - step; var (fm, gm) = Eval();
                xs[i] = x0[i];
                for (var r = 0; r < ns; r++) A[r][j] = (fp[r] - fm[r]) / (2 * step);
                for (var r = 0; r < ny; r++) C[r][j] = (gp[r] - gm[r]) / (2 * step);
            }
            var all = us.Concat(ws).ToArray();
            for (var j = 0; j < nu; j++)
            {
                var step = 1e-6 * Math.Max(1, Math.Abs(all[j].Replace ? all[j].Base : 0));
                all[j].Value = step; var (fp, gp) = Eval();
                all[j].Value = -step; var (fm, gm) = Eval();
                all[j].Value = 0;
                for (var r = 0; r < ns; r++) B[r][j] = (fp[r] - fm[r]) / (2 * step);
                for (var r = 0; r < ny; r++) D[r][j] = (gp[r] - gm[r]) / (2 * step);
            }
            // Rundungsrauschen der Differenzen entfernen
            var scale = new[] { A, B, C, D }.SelectMany(m => m).SelectMany(r => r).Select(Math.Abs).DefaultIfEmpty(0).Max();
            foreach (var m in new[] { A, B, C, D }) foreach (var row in m) for (var c = 0; c < row.Length; c++) if (Math.Abs(row[c]) < 1e-9 * Math.Max(1, scale)) row[c] = 0;
            return new LinResult
            {
                A = A, B = B, C = C, D = D, States = states.Select(s => s.Name).ToArray(), Time = t0, Y0 = y0,
                Delays = delays.Select(d => new LinDelay { Block = d.Id, Delay = ((IDelayBlock)d.Block).Delay }).ToArray(),
                Frozen = nodes.Where(n => keep.Contains(n) && n.HasUpdate && n.Block is not IDelayBlock).Select(n => n.Id).ToArray(),
            };
        }
        finally
        {
            foreach (var n in nodes) n.Inj = null;
        }
    }

    private static double[][] Rect(int r, int c) => Enumerable.Range(0, r).Select(_ => new double[c]).ToArray();

    /// <summary>
    /// Blöcke, deren Zustände die Übertragung von den Eingängen zu den Ausgängen beeinflussen: vorwärts erreichbar von
    /// einem gestörten Signal und rückwärts erreichbar von einem gemessenen. Aufgeschnittene Signale (Totzeiten, offene
    /// Eingänge) unterbrechen den Weg.
    /// </summary>
    /// <param name="delays">aufgeschnittene Totzeiten</param>
    private HashSet<SimNode> Relevant((SimNode Node, int Index)[] ins, LinPoint[] specIn, (SimNode Node, int Index)[] outs, SimNode[] delays)
    {
        var consumers = nodes.ToDictionary(n => n, _ => new List<(SimNode To, int Port)>());
        foreach (var n in nodes) for (var i = 0; i < n.Ni; i++) if (n.SrcNode[i] is { } s) consumers[s].Add((n, n.SrcPort[i]));
        var cutOut = new HashSet<SimNode>(delays);
        foreach (var (p, i) in specIn.Select((p, i) => (p, i))) if (p.Open) cutOut.Add(ins[i].Node);

        var fwd = new HashSet<SimNode>();
        void Forward(SimNode n)
        {
            if (!fwd.Add(n) || cutOut.Contains(n)) return; // Ausgang aufgeschnitten: dahinter wirkt nur die Störung
            foreach (var (to, _) in consumers[n]) Forward(to);
        }
        void Consumers(SimNode n, int port) { foreach (var (to, p) in consumers[n]) if (p == port) Forward(to); }
        // Die Störung wirkt erst hinter dem Block, der das Signal ausgibt
        foreach (var (n, index) in ins) Consumers(n, Array.IndexOf(n.YOff, index));
        foreach (var d in delays) foreach (var (to, _) in consumers[d]) Forward(to);

        var bwd = new HashSet<SimNode>();
        void Backward(SimNode n, bool start)
        {
            if (!start && cutOut.Contains(n)) return; // Wert ist dort fest oder die Störung selbst
            if (!bwd.Add(n)) return;
            foreach (var s in n.SrcNode) if (s != null) Backward(s, false);
        }
        foreach (var (n, _) in outs) Backward(n, false);
        foreach (var d in delays) Backward(d, true);
        fwd.IntersectWith(bwd);
        return fwd;
    }
}
