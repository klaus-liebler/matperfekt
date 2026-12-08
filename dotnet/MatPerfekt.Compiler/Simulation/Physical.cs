// Physikalische (akausale) Modellierung wie Simscape, erster Teil: Elektrik, Mechanik rotatorisch und translatorisch.
//
// Physikalische Blöcke haben neben Signal-Ein- und -Ausgängen Anschlüsse ohne Richtung (Erhaltungsports). Im Editor liegen
// sie links hinter den Signaleingängen und rechts hinter den Signalausgängen; eine Linie zwischen zwei solchen Anschlüssen
// verbindet sie zu einem Knoten, gleich in welcher Richtung sie gezogen ist. Je Knoten gibt es eine Potentialgröße
// (Spannung, Winkelgeschwindigkeit, Geschwindigkeit) und die Flüsse (Strom, Moment, Kraft) aller Bauteile am Knoten
// summieren sich zu null (Kirchhoff).
//
// Vor dem Rechnen ersetzt Rewrite jedes zusammenhängende Netz durch einen Block (NetworkBlock): seine Eingänge sind die
// Signaleingänge der gesteuerten Quellen, seine Ausgänge die der Sensoren. Der Block löst das Netz als DAE mit eigenem
// impliziten Verfahren (BDF2, im ersten Schritt Euler rückwärts) und dem Newton-Verfahren, je Hauptschritt des
// Simulators einmal; in den Zwischenstufen des Solvers halten seine Ausgänge. Anfangswerte der Zustände (Spannung am
// Kondensator, Geschwindigkeit einer Masse …) gelten unmittelbar vor t = 0; widersprechen sie sich (zwei starr verbundene
// Massen mit verschiedener Geschwindigkeit), gleicht ein kurzer Schritt sie wie ein Stoß aus (Impuls und Ladung bleiben).
// Hängt ein Sensor sofort von einem Eingang ab (Spannungsquelle an Widerstand), rechnet der Block mit Durchgriff;
// sonst nimmt er die Eingänge des vorigen Schritts, damit Regelkreise über das Netz keine algebraische Schleife bilden.
using System.Globalization;

namespace MatPerfekt.Simulation;

internal enum Domain { Any, Electrical, Rotational, Translational, Hydraulic }

/// <summary>Bauteil eines physikalischen Netzes</summary>
internal abstract class PhysComponent
{
    public string Id = "";
    public virtual int SignalIn => 0;
    public virtual int SignalOut => 0;
    /// <summary>Anschlüsse links (nach den Signaleingängen) und rechts (nach den Signalausgängen)</summary>
    public abstract Domain[] Left { get; }
    public virtual Domain[] Right => [];
    /// <summary>Eigene Unbekannte (Ströme, Zustände) mit je einer Gleichung</summary>
    public virtual int Internal => 0;
    /// <summary>Anfangswert je eigener Unbekannter: NaN = algebraisch, sonst Zustand mit Ableitung</summary>
    public virtual double[] Initial => [];
    public virtual void Setup(Resolved r) { }
    /// <summary>Flüsse in die Anschlüsse, Gleichungen der eigenen Unbekannten, Sensorwerte</summary>
    public abstract void Eval(PhysEval e);

    protected static double P(Resolved r, string name, double fallback)
    {
        var v = r[name];
        return double.IsNaN(v) ? fallback : v;
    }
    protected static double Positive(Resolved r, string name, double fallback, bool zero = false)
    {
        var v = P(r, name, fallback);
        if (!(zero ? v >= 0 : v > 0) || double.IsInfinity(v)) throw new Exception($"{name} muss {(zero ? "≥ 0" : "größer als 0")} sein");
        return v;
    }
}

/// <summary>Sicht eines Bauteils auf das Netz beim Auswerten</summary>
internal sealed class PhysEval
{
    internal double[] Y = [], Dy = [], R = [], U = [], Out = [];
    internal int[] Nodes = [];
    internal int Off, InOff, OutOff;
    internal bool[] Diff = [];
    public double T;

    public double E(int port) { var n = Nodes[port]; return n < 0 ? 0 : Y[n]; }
    public double Z(int j) => Y[Off + j];
    public double Dz(int j) => Dy[Off + j];
    public void Flow(int port, double f) { var n = Nodes[port]; if (n >= 0) R[n] += f; }
    public void Eq(int j, double r) => R[Off + j] += r;
    public double Input(int k) => U[InOff + k];
    public void Output(int k, double v) => Out[OutOff + k] = v;
}

/// <summary>Ein zusammenhängendes physikalisches Netz als Block des Simulators</summary>
internal sealed class NetworkBlock : SimBlock
{
    private readonly PhysComponent[] comps;
    private readonly int[][] nodes;
    private readonly int[] off, inOff, outOff;
    private readonly int n, ni, no;
    private readonly bool[] diff;
    private readonly double[] init;
    private readonly bool feedthrough;
    private readonly PhysEval ev = new();

    // Verlauf: letzte zwei übernommene Lösungen
    private double[] y0 = [], y1 = [], yTrial = [], uHeld = [], uTrial = [], outTrial = [];
    private double t0, t1, tTrial = double.NaN;
    private int committed;

    public NetworkBlock(PhysComponent[] comps, int[][] nodes, int nodeCount, bool[] loopOut)
    {
        this.comps = comps; this.nodes = nodes;
        off = new int[comps.Length]; inOff = new int[comps.Length]; outOff = new int[comps.Length];
        int k = nodeCount, i0 = 0, o0 = 0;
        for (int c = 0; c < comps.Length; c++)
        {
            off[c] = k; k += comps[c].Internal;
            inOff[c] = i0; i0 += comps[c].SignalIn;
            outOff[c] = o0; o0 += comps[c].SignalOut;
        }
        n = k; ni = i0; no = o0;
        diff = new bool[n]; init = new double[n];
        for (int c = 0; c < comps.Length; c++)
        {
            var iv = comps[c].Initial;
            for (int j = 0; j < comps[c].Internal; j++)
            {
                var v = j < iv.Length ? iv[j] : double.NaN;
                diff[off[c] + j] = !double.IsNaN(v);
                init[off[c] + j] = double.IsNaN(v) ? 0 : v;
            }
        }
        // Ohne Rückführung von den Sensoren zu den Quellen rechnet das Netz immer mit den aktuellen Eingängen (genau);
        // in einem Regelkreis nur, wenn ein Sensor sofort vom Eingang abhängt (sonst wären es algebraische Schleifen)
        feedthrough = ni > 0 && no > 0 && (!loopOut.Any(x => x) || Probe(loopOut));
    }

    public override int Inputs(Resolved r) => ni;
    public override int Outputs(Resolved r) => no;
    public override bool Feedthrough(Resolved r) => feedthrough;

    /// <summary>
    /// Hängt ein Ausgang sofort (ohne Zustand dazwischen) von einem Eingang ab? Geprüft mit einem sehr kurzen Schritt bei zwei
    /// Schrittweiten: Über einen Zustand (Drehzahl hinter einer Trägheit) schrumpft die Änderung mit der Schrittweite, bei
    /// Durchgriff (Spannungsteiler) bleibt sie gleich. Eine Schranke allein hielt große Momente an kleinen Trägheiten für Durchgriff
    /// </summary>
    private bool Probe(bool[] which)
    {
        double[] Change(double dt)
        {
            var u = new double[ni];
            var y = (double[])init.Clone();
            Solve(0, y, init, init, dt, 0, u, true);
            var baseOut = (double[])ev.Out.Clone();
            var most = new double[no];
            foreach (var du in new[] { 1e-3, 1.0 })
                for (int k = 0; k < ni; k++)
                {
                    Array.Clear(u); u[k] = du;
                    var yy = (double[])y.Clone();
                    Solve(0, yy, init, init, dt, 0, u, true);
                    for (int o = 0; o < no; o++) most[o] = Math.Max(most[o], Math.Abs(ev.Out[o] - baseOut[o]) / (1 + Math.Abs(baseOut[o])));
                }
            return most;
        }
        var a = Change(1e-6);
        var b = Change(1e-9);
        for (int o = 0; o < no; o++) if (which[o] && b[o] > 1e-9 && b[o] > 0.1 * a[o]) return true;
        return false;
    }

    public override void Init(Ctx c)
    {
        y0 = (double[])init.Clone();
        // Vor dem ersten Hauptschritt sind die Eingänge noch nicht berechnet
        uHeld = c.U.Select(v => double.IsFinite(v) ? v : 0).ToArray();
        // Konsistente Anfangswerte: sehr kurzer Schritt Euler rückwärts aus den Anfangswerten der Zustände (10⁻⁶·h: kurz genug,
        // dass nichts geschieht außer den Sprüngen, lang genug, dass Stoßmomente wie J/dt die Matrix nicht numerisch singulär machen)
        Solve(c.T, y0, init, init, 1e-6 * Math.Max(c.H, 1e-6), 0, uHeld, true);
        y1 = (double[])y0.Clone();
        t0 = t1 = c.T;
        committed = 0;
        tTrial = c.T; yTrial = (double[])y0.Clone(); uTrial = (double[])uHeld.Clone(); outTrial = (double[])ev.Out.Clone();
    }

    private void StepTo(Ctx c)
    {
        var u = feedthrough ? c.U : uHeld;
        for (int i = 0; i < u.Length; i++)
            if (!double.IsFinite(u[i])) throw new Exception($"Eingang {i + 1} des physikalischen Netzes ist {u[i].ToString(CultureInfo.InvariantCulture)} (t = {Fmt(c.T)})");
        if (c.T == tTrial && Same(u, uTrial)) return;
        var dt = c.T - t0;
        var y = (double[])y0.Clone();
        if (dt <= 0) { Solve(c.T, y, y0, y0, 1e-6 * Math.Max(c.H, 1e-6), 0, u, true); }
        else if (committed == 0) Solve(c.T, y, y0, y0, dt, 0, u, true);
        else Solve(c.T, y, y0, y1, dt, t0 - t1, u, false);
        yTrial = y; tTrial = c.T; uTrial = (double[])u.Clone(); outTrial = (double[])ev.Out.Clone();
    }

    private static bool Same(double[] a, double[] b)
    {
        if (a.Length != b.Length) return false;
        for (int i = 0; i < a.Length; i++) if (a[i] != b[i] && !(double.IsNaN(a[i]) && double.IsNaN(b[i]))) return false;
        return true;
    }

    public override void Output(Ctx c)
    {
        if (c.Major) StepTo(c);
        Array.Copy(outTrial, c.Y, no);
    }

    public override void Update(Ctx c)
    {
        StepTo(c);
        if (c.T > t0) { y1 = y0; t1 = t0; committed++; }
        if (c.T >= t0) { y0 = (double[])yTrial.Clone(); t0 = c.T; }
        uHeld = (double[])c.U.Clone();
    }

    // ---- Newton-Verfahren mit BDF ------------------------------------------------------------------------------------
    private double[] r = [], rp = [], dy = [], jac = [], rowScale = [], colScale = [], yKeep = [];
    private int[] piv = [];

    /// <summary>Löst das Netz bei t; y: Startwert und Ergebnis. euler: Euler rückwärts aus yPrev, sonst BDF2 mit yPrev, yPrev2</summary>
    private void Solve(double t, double[] y, double[] yPrev, double[] yPrev2, double dt, double dtPrev, double[] u, bool euler)
    {
        if (r.Length != n) { r = new double[n]; rp = new double[n]; dy = new double[n]; jac = new double[n * n]; piv = new int[n]; rowScale = new double[n]; colScale = new double[n]; yKeep = new double[n]; }
        // dz = a·y + b (nur für Zustände)
        double a; var b = new double[n];
        if (euler) { a = 1 / dt; for (int i = 0; i < n; i++) b[i] = -yPrev[i] / dt; }
        else
        {
            var w = dt / dtPrev;
            a = (1 + 2 * w) / (1 + w) / dt;
            for (int i = 0; i < n; i++) b[i] = (-(1 + w) * yPrev[i] + w * w / (1 + w) * yPrev2[i]) / dt;
        }
        ev.U = u; ev.T = t;
        if (ev.Out.Length != no) ev.Out = new double[no];
        if (n == 0) { Residual(y, a, b, r); return; }
        // Erst das reine Newton-Verfahren (schnell, an Knicken wie Anschlägen robust); konvergiert es nicht, noch einmal vom selben
        // Startwert gedämpft (Liniensuche): steile, glatte Kennlinien (Kupplung beim Haften, Reifen) springen sonst hin und her
        var start = (double[])y.Clone();
        for (int pass = 0; pass < 2; pass++)
        {
            if (pass == 1) Array.Copy(start, y, n);
            for (int it = 0; it < 60; it++)
            {
                Residual(y, a, b, r);
                // Jacobi-Matrix numerisch
                for (int j = 0; j < n; j++)
                {
                    var keep = y[j];
                    var hstep = 1e-7 * Math.Max(1, Math.Abs(keep));
                    y[j] = keep + hstep;
                    Residual(y, a, b, rp);
                    y[j] = keep;
                    for (int i = 0; i < n; i++) jac[i * n + j] = (rp[i] - r[i]) / hstep;
                }
                Residual(y, a, b, r);
                // Zeilen auf 1 skalieren: Gleichungen mit L/dt und mit Leitwerten liegen sonst viele Zehnerpotenzen auseinander
                for (int i = 0; i < n; i++)
                {
                    double m = 0;
                    for (int j = 0; j < n; j++) m = Math.Max(m, Math.Abs(jac[i * n + j]));
                    rowScale[i] = m > 0 && double.IsFinite(m) ? m : 1;
                    for (int j = 0; j < n; j++) jac[i * n + j] /= rowScale[i];
                    r[i] /= rowScale[i];
                }
                // Spalten ebenso: Unbekannte wie das Moment im Differential stehen neben J/dt (im Ausgleichsschritt bei t = 0 bis 1e13)
                // sonst unter der Schwelle für singulär
                for (int j = 0; j < n; j++)
                {
                    double m = 0;
                    for (int i = 0; i < n; i++) m = Math.Max(m, Math.Abs(jac[i * n + j]));
                    colScale[j] = m > 0 && double.IsFinite(m) ? m : 1;
                    for (int i = 0; i < n; i++) jac[i * n + j] /= colScale[j];
                }
                if (!Lu())
                    throw new Exception($"Das physikalische Netz ist nicht eindeutig lösbar (t = {Fmt(t)}). Fehlt eine Referenz (elektrische Masse, mechanische Referenz) oder sind zwei Quellen parallel bzw. Stromquellen in Reihe?");
                for (int i = 0; i < n; i++) dy[i] = -r[i];
                Back(dy);
                for (int j = 0; j < n; j++) dy[j] /= colScale[j];
                // gedämpft: Schritt halbieren, solange das (skalierte) Residuum nicht kleiner wird
                double norm0 = Norm(r), lambda = 1;
                Array.Copy(y, yKeep, n);
                for (int i = 0; i < n; i++) y[i] = yKeep[i] + dy[i];
                while (pass == 1)
                {
                    for (int i = 0; i < n; i++) y[i] = yKeep[i] + lambda * dy[i];
                    Residual(y, a, b, rp);
                    for (int i = 0; i < n; i++) rp[i] /= rowScale[i];
                    var norm = Norm(rp);
                    if (norm <= (1 - 1e-4 * lambda) * norm0 || !double.IsFinite(norm0)) break;
                    lambda /= 2;
                    // Kein kürzerer Schritt verkleinert das Residuum (Knick in der Kennlinie, etwa am Anschlag): voller Schritt wie ohne Dämpfung
                    if (lambda < 1.0 / 256) { lambda = 1; for (int i = 0; i < n; i++) y[i] = yKeep[i] + dy[i]; break; }
                }
                double step = 0, size = 0;
                for (int i = 0; i < n; i++) { step = Math.Max(step, Math.Abs(lambda * dy[i]) / (1 + Math.Abs(y[i]))); size = Math.Max(size, Math.Abs(y[i])); }
                if (!double.IsFinite(size)) break;
                if (step < 1e-10) { Residual(y, a, b, r); return; }
            }
        }
        throw new Exception($"Das physikalische Netz konvergiert nicht (t = {Fmt(t)}): Parameter prüfen, Schrittweite verkleinern");
    }

    private static double Norm(double[] v) { double s = 0; foreach (var x in v) s += x * x; return Math.Sqrt(s); }

    private static string Fmt(double t) => t.ToString("G6", CultureInfo.InvariantCulture);

    private void Residual(double[] y, double a, double[] b, double[] res)
    {
        Array.Clear(res);
        if (dyBuf.Length != n) dyBuf = new double[n];
        for (int i = 0; i < n; i++) dyBuf[i] = diff[i] ? a * y[i] + b[i] : double.NaN;
        ev.Y = y; ev.Dy = dyBuf; ev.R = res;
        for (int c = 0; c < comps.Length; c++)
        {
            ev.Nodes = nodes[c]; ev.Off = off[c]; ev.InOff = inOff[c]; ev.OutOff = outOff[c];
            try { comps[c].Eval(ev); }
            catch (Exception e) { throw new SimulationException($"{comps[c].Id}: {e.Message}", comps[c].Id); }
        }
    }
    private double[] dyBuf = [];

    private bool Lu()
    {
        double scale = 0;
        for (int i = 0; i < n * n; i++) scale = Math.Max(scale, Math.Abs(jac[i]));
        if (!(scale > 0) || !double.IsFinite(scale)) return false;
        for (int k = 0; k < n; k++)
        {
            int p = k; double max = Math.Abs(jac[k * n + k]);
            for (int i = k + 1; i < n; i++) { var v = Math.Abs(jac[i * n + k]); if (v > max) { max = v; p = i; } }
            if (max <= 1e-12 * scale) return false;
            piv[k] = p;
            if (p != k) for (int j = 0; j < n; j++) (jac[k * n + j], jac[p * n + j]) = (jac[p * n + j], jac[k * n + j]);
            for (int i = k + 1; i < n; i++)
            {
                var f = jac[i * n + k] /= jac[k * n + k];
                if (f != 0) for (int j = k + 1; j < n; j++) jac[i * n + j] -= f * jac[k * n + j];
            }
        }
        return true;
    }

    private void Back(double[] x)
    {
        for (int k = 0; k < n; k++) { var p = piv[k]; if (p != k) (x[k], x[p]) = (x[p], x[k]); }
        for (int i = 0; i < n; i++) for (int j = 0; j < i; j++) x[i] -= jac[i * n + j] * x[j];
        for (int i = n - 1; i >= 0; i--) { for (int j = i + 1; j < n; j++) x[i] -= jac[i * n + j] * x[j]; x[i] /= jac[i * n + i]; }
    }

    // ---- Modell umbauen ----------------------------------------------------------------------------------------------
    private const string Prefix = "~netz";

    /// <summary>Ersetzt die physikalischen Blöcke durch je einen Block pro Netz; ohne physikalische Blöcke bleibt alles gleich</summary>
    public static (SimModel, Func<string, SimBlock?>) Rewrite(SimModel model, Func<string, SimBlock?> create)
    {
        var comps = new Dictionary<string, PhysComponent>();
        foreach (var b in model.Blocks)
        {
            if (!PhysicalLibrary.Types.TryGetValue(b.Type, out var make)) continue;
            var c = make(); c.Id = b.Id;
            try { c.Setup(new Resolved(b.P, b.V) { S = b.S ?? new() }); }
            catch (Exception e) when (e is not SimulationException) { throw new SimulationException($"{b.Id}: {e.Message}", b.Id); }
            comps[b.Id] = c;
        }
        if (comps.Count == 0) return (model, create);

        // Anschlüsse durchnummerieren: je Bauteil erst links, dann rechts
        var portBase = new Dictionary<string, int>();
        var portDomain = new List<Domain>();
        var portOwner = new List<string>();
        foreach (var (id, c) in comps)
        {
            portBase[id] = portDomain.Count;
            foreach (var d in c.Left.Concat(c.Right)) { portDomain.Add(d); portOwner.Add(id); }
        }
        var node = new UnionFind(portDomain.Count);
        var net = new UnionFind(portDomain.Count);
        foreach (var (id, c) in comps)
        {
            var p0 = portBase[id];
            for (int i = 1; i < c.Left.Length + c.Right.Length; i++) net.Join(p0, p0 + i);
            if (c is PhysicalJunction) node.Join(p0, p0 + 1);
        }
        int? PhysPort(SimEnd e, bool from)
        {
            if (!comps.TryGetValue(e.Block, out var c)) return null;
            var k = e.Port - (from ? c.SignalOut : c.SignalIn);
            if (k < 0) return null;
            var side = from ? c.Right : c.Left;
            if (k >= side.Length) return null;
            return portBase[e.Block] + (from ? c.Left.Length : 0) + k;
        }
        var lines = new List<SimLine>();
        var physLines = new List<(SimLine Line, int A, int B)>();
        foreach (var l in model.Lines)
        {
            var a = PhysPort(l.From, true);
            var b = PhysPort(l.To, false);
            // auch rückwärts gezogene Linien (Eingang links an Eingang links usw. kommen so nicht vor, aber aus dem Skript)
            if (a == null && b == null) { lines.Add(l); continue; }
            if (a == null || b == null)
            {
                var phys = a != null ? l.From.Block : l.To.Block;
                var other = a != null ? l.To.Block : l.From.Block;
                throw new SimulationException($"{phys}: Physikalischer Anschluss mit dem Signal von {other} verbunden. Dazwischen gehört ein Sensor oder eine gesteuerte Quelle", phys);
            }
            physLines.Add((l, a.Value, b.Value));
            node.Join(a.Value, b.Value); net.Join(a.Value, b.Value);
        }
        // Domäne je Knoten prüfen
        var nodeDomain = new Dictionary<int, (Domain D, string Id)>();
        for (int p = 0; p < portDomain.Count; p++)
        {
            if (portDomain[p] == Domain.Any) continue;
            var root = node.Find(p);
            if (nodeDomain.TryGetValue(root, out var have) && have.D != portDomain[p])
                throw new SimulationException($"{portOwner[p]}: {Name(portDomain[p])} an {Name(have.D)} von {have.Id} angeschlossen", portOwner[p]);
            nodeDomain.TryAdd(root, (portDomain[p], portOwner[p]));
        }
        var ground = new HashSet<int>();
        foreach (var (id, c) in comps) if (c is PhysicalReference) ground.Add(node.Find(portBase[id]));

        // Netze bilden
        var groups = comps.GroupBy(kv => net.Find(portBase[kv.Key])).ToList();
        var blocks = model.Blocks.Where(b => !comps.ContainsKey(b.Id)).ToList();
        var made = new Dictionary<string, Func<SimBlock>>();
        var remapIn = new Dictionary<(string, int), SimEnd>();
        var remapOut = new Dictionary<(string, int), SimEnd>();
        int netNo = 0;
        foreach (var g in groups)
        {
            var list = g.Select(kv => kv.Value).Where(c => c is not PhysicalJunction and not PhysicalReference).ToArray();
            var id = $"{Prefix}{++netNo}";
            var index = new Dictionary<int, int>();
            var nodesOf = new int[list.Length][];
            for (int k = 0; k < list.Length; k++)
            {
                var c = list[k];
                nodesOf[k] = new int[c.Left.Length + c.Right.Length];
                for (int i = 0; i < nodesOf[k].Length; i++)
                {
                    var root = node.Find(portBase[c.Id] + i);
                    if (ground.Contains(root)) { nodesOf[k][i] = -1; continue; }
                    if (!index.TryGetValue(root, out var ix)) index[root] = ix = index.Count;
                    nodesOf[k][i] = ix;
                }
            }
            int iin = 0, iout = 0;
            foreach (var c in list)
            {
                for (int k = 0; k < c.SignalIn; k++) remapIn[(c.Id, k)] = new SimEnd { Block = id, Port = iin++ };
                for (int k = 0; k < c.SignalOut; k++) remapOut[(c.Id, k)] = new SimEnd { Block = id, Port = iout++ };
            }
            var nodeCount = index.Count;
            var loop = InLoop(id, lines, remapIn, remapOut, list, model.Blocks, create, iout);
            NetworkBlock first;
            try { first = new NetworkBlock(list, nodesOf, nodeCount, loop); }
            catch (SimulationException) { throw; }
            catch (Exception e) { throw new SimulationException($"{list.FirstOrDefault()?.Id ?? id}: {e.Message}", list.FirstOrDefault()?.Id); }
            var used = false;
            made[id] = () =>
            {
                if (!used) { used = true; return first; }
                return new NetworkBlock(list, nodesOf, nodeCount, loop);
            };
            blocks.Add(new SimBlockInstance { Id = id, Type = id });
        }
        foreach (var l in lines)
        {
            if (remapIn.TryGetValue((l.To.Block, l.To.Port), out var to)) l.To = to;
            if (remapOut.TryGetValue((l.From.Block, l.From.Port), out var from)) l.From = from;
        }
        var result = new SimModel
        {
            StopTime = model.StopTime, Step = model.Step, Solver = model.Solver, RelTol = model.RelTol, AbsTol = model.AbsTol,
            MaxStep = model.MaxStep, ZeroCrossing = model.ZeroCrossing, InitialState = model.InitialState, SaveFinalState = model.SaveFinalState,
            Blocks = [.. blocks], Lines = [.. lines],
        };
        return (result, type => made.TryGetValue(type, out var f) ? f() : create(type));
    }

    /// <summary>Führt ein Signalweg aus Blöcken mit Durchgriff von einem Sensor des Netzes zurück zu einer seiner Quellen?</summary>
    private static bool[] InLoop(string id, List<SimLine> lines, Dictionary<(string, int), SimEnd> remapIn, Dictionary<(string, int), SimEnd> remapOut,
        PhysComponent[] list, SimBlockInstance[] blocks, Func<string, SimBlock?> create, int no)
    {
        var mine = list.Select(c => c.Id).ToHashSet();
        string Of(SimEnd e, bool from)
        {
            if (!mine.Contains(e.Block)) return remapIn.ContainsKey((e.Block, e.Port)) || remapOut.ContainsKey((e.Block, e.Port)) ? "~anderes Netz" : e.Block;
            return (from ? remapOut : remapIn).ContainsKey((e.Block, e.Port)) ? id : e.Block;
        }
        var byId = blocks.ToDictionary(b => b.Id);
        var ft = new Dictionary<string, bool>();
        bool Ft(string b)
        {
            if (b.StartsWith("~", StringComparison.Ordinal)) return true;
            if (ft.TryGetValue(b, out var v)) return v;
            v = true;
            if (byId.TryGetValue(b, out var inst))
                try { v = create(inst.Type)?.Feedthrough(new Resolved(inst.P, inst.V) { S = inst.S ?? new() }) ?? true; } catch { v = true; }
            return ft[b] = v;
        }
        var edges = lines.GroupBy(l => Of(l.From, true)).ToDictionary(g => g.Key, g => g.Select(l => Of(l.To, false)).ToList());
        // je Ausgang des Netzes: führt von ihm ein Weg über Blöcke mit Durchgriff zurück zu einem Eingang?
        var loop = new bool[no];
        for (int o = 0; o < no; o++)
        {
            var seen = new HashSet<string>();
            var todo = new Stack<string>();
            foreach (var l in lines)
                if (mine.Contains(l.From.Block) && remapOut.TryGetValue((l.From.Block, l.From.Port), out var e) && e.Port == o) todo.Push(Of(l.To, false));
            while (todo.Count > 0 && !loop[o])
            {
                var b = todo.Pop();
                if (b == id) { loop[o] = true; break; }
                if (!seen.Add(b) || !Ft(b) || !edges.TryGetValue(b, out var next)) continue;
                foreach (var t in next) todo.Push(t);
            }
        }
        return loop;
    }

    private static string Name(Domain d) => d switch
    {
        Domain.Electrical => "Elektrischer Anschluss",
        Domain.Rotational => "Drehender Anschluss (rotatorisch)",
        Domain.Translational => "Verschiebender Anschluss (translatorisch)",
        Domain.Hydraulic => "Hydraulischer Anschluss",
        _ => "Anschluss",
    };

    private sealed class UnionFind(int n)
    {
        private readonly int[] p = Enumerable.Range(0, n).ToArray();
        public int Find(int i) { while (p[i] != i) i = p[i] = p[p[i]]; return i; }
        public void Join(int a, int b) { a = Find(a); b = Find(b); if (a != b) p[Math.Max(a, b)] = Math.Min(a, b); }
    }
}
