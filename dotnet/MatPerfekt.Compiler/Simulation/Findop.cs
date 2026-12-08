// Arbeitspunkt bestimmen (wie findop/trim in Simulink): Zustände x, freie Eingänge u und die Ausgänge der Totzeiten w so, dass
// alle Ableitungen null sind (x' = 0), die vorgegebenen Signale ihren Zielwert haben und jede Totzeit ihren Eingang
// ausgibt (stationär). Gelöst als nichtlineare Ausgleichsrechnung mit Levenberg-Marquardt und numerischer Jacobi-Matrix.
// Eingänge ersetzen das Signal am Ausgang eines Blocks (fester Wert oder unbekannt), Ausgänge sind gemessene Signale.
namespace MatPerfekt.Simulation;

/// <summary>Eingang für Findop: Signal am Ausgang Port von Block, mit festem Wert (Known) oder als Unbekannte mit Startwert.</summary>
public sealed class TrimInput { public string Block { get; set; } = ""; public int Port { get; set; } public double Value { get; set; } public bool Known { get; set; } = true; }
/// <summary>Signal mit Zielwert</summary>
public sealed class TrimOutput { public string Block { get; set; } = ""; public int Port { get; set; } public double Value { get; set; } }
public sealed class TrimSpec
{
    public TrimInput[] Inputs { get; set; } = [];
    public TrimOutput[] Outputs { get; set; } = [];
    public int MaxIterations { get; set; } = 200;
    /// <summary>Abbruch, wenn alle Gleichungen kleiner als Tol·(1 + Größenordnung) sind</summary>
    public double Tol { get; set; } = 1e-9;
}
/// <summary>Wert einer aufgeschnittenen Totzeit im Arbeitspunkt</summary>
public sealed class TrimDelay { public string Block { get; set; } = ""; public double Value { get; set; } }
/// <summary>Arbeitspunkt: alle kontinuierlichen Zustände, Eingangswerte und Totzeiten (für Linearize um diesen Punkt).</summary>
public sealed class OpPoint
{
    public double[] X { get; set; } = [];
    public TrimInput[] Inputs { get; set; } = [];
    public TrimDelay[] Delays { get; set; } = [];
}
public sealed class TrimResult
{
    public double[] X { get; set; } = [];
    /// <summary>Name je Zustand wie bei Linearize</summary>
    public string[] States { get; set; } = [];
    /// <summary>Ableitungen im Ergebnis (im Gleichgewicht nahe null)</summary>
    public double[] Dx { get; set; } = [];
    /// <summary>Werte der Eingänge (auch der freien)</summary>
    public double[] U { get; set; } = [];
    /// <summary>Werte der vorgegebenen Signale</summary>
    public double[] Y { get; set; } = [];
    public TrimDelay[] Delays { get; set; } = [];
    /// <summary>Größter Betrag der Gleichungen</summary>
    public double Residual { get; set; }
    public int Iterations { get; set; }
    public bool Converged { get; set; }
    /// <summary>Zeit, zu der die Quellen ausgewertet werden (Startpunkt der Suche)</summary>
    public double Time { get; set; }
    /// <summary>Diskrete Blöcke und Speicher, die eingefroren bleiben</summary>
    public string[] Frozen { get; set; } = [];
    /// <summary>Zustände, deren Ableitung am Ende nicht null ist (z. B. freier Integrator)</summary>
    public string[] Unsteady { get; set; } = [];

    /// <summary>JSON mit Namen in camelCase (von Hand, ohne Quellgenerator; NaN als null)</summary>
    public string ToJson()
    {
        using var ms = new MemoryStream();
        using (var w = new System.Text.Json.Utf8JsonWriter(ms))
        {
            static void Nums(System.Text.Json.Utf8JsonWriter w, string name, double[] v)
            {
                w.WriteStartArray(name);
                foreach (var d in v) if (double.IsFinite(d)) w.WriteNumberValue(d); else w.WriteNullValue();
                w.WriteEndArray();
            }
            static void Strs(System.Text.Json.Utf8JsonWriter w, string name, string[] v) { w.WriteStartArray(name); foreach (var s in v) w.WriteStringValue(s); w.WriteEndArray(); }
            w.WriteStartObject();
            Nums(w, "x", X); Strs(w, "states", States); Nums(w, "dx", Dx); Nums(w, "u", U); Nums(w, "y", Y);
            w.WriteStartArray("delays");
            foreach (var d in Delays) { w.WriteStartObject(); w.WriteString("block", d.Block); w.WriteNumber("value", d.Value); w.WriteEndObject(); }
            w.WriteEndArray();
            if (double.IsFinite(Residual)) w.WriteNumber("residual", Residual); else w.WriteNull("residual");
            w.WriteNumber("iterations", Iterations); w.WriteBoolean("converged", Converged); w.WriteNumber("time", Time);
            Strs(w, "frozen", Frozen); Strs(w, "unsteady", Unsteady);
            w.WriteEndObject();
        }
        return System.Text.Encoding.UTF8.GetString(ms.ToArray());
    }
}

public sealed partial class Simulator
{
    /// <summary>Signal am Ausgang port von block (für Linearize und Findop)</summary>
    private (SimNode Node, int Index) SignalOf(string block, int port, string what, string tool)
    {
        var n = nodes.FirstOrDefault(x => x.Id == block)
            ?? throw new SimulationException($"{tool}: {what} \"{block}\" gibt es nicht. Blöcke: {string.Join(", ", nodes.Select(x => x.Id))}");
        if (port < 0 || port >= n.No) throw new SimulationException($"{tool}: {block} hat keinen Ausgang {port} (Ausgänge 0 bis {n.No - 1})", block);
        if (n.OutW[port] != 1) throw new SimulationException($"{tool}: {block} gibt ein Vektorsignal aus. Erst mit Demux aufteilen", block);
        return (n, n.YOff[port]);
    }

    private Injection Inject(SimNode n, int index, bool replace, double value)
    {
        var j = new Injection { Index = index, Replace = replace, Base = replace ? 0 : n.Y[index], Value = value };
        n.Inj = [.. n.Inj ?? [], j];
        return j;
    }

    private string[] StateNames()
    {
        var names = new string[nx];
        foreach (var n in nodes) for (var i = 0; i < n.Nx; i++) names[n.XOff + i] = n.Nx == 1 ? n.Id : $"{n.Id}[{i}]";
        return names;
    }

    /// <summary>Stellt einen Arbeitspunkt ein (Zustände, Eingänge, Totzeiten); die Injektionen bleiben, bis Inj geleert wird.</summary>
    private void ApplyOp(OpPoint op, string tool)
    {
        if (op.X.Length != nx) throw new SimulationException($"{tool}: Der Arbeitspunkt hat {op.X.Length} Zustände, das Modell {nx}. Arbeitspunkt mit demselben Modell bestimmen");
        Array.Copy(op.X, x, nx);
        foreach (var u in op.Inputs) { var (n, i) = SignalOf(u.Block, u.Port, "Eingang", tool); Inject(n, i, true, u.Value); }
        foreach (var d in op.Delays) { var (n, i) = SignalOf(d.Block, 0, "Totzeit", tool); Inject(n, i, true, d.Value); }
    }

    public TrimResult Findop(TrimSpec spec, double t)
    {
        if (!(t >= 0)) throw new SimulationException("Findop: Zeit muss ≥ 0 sein");
        if (!Endless && t > model.StopTime + 1e-9) throw new SimulationException($"Findop: t = {t} s liegt hinter der Stoppzeit {model.StopTime} s");
        Advance();
        while (k * h < t - 1e-9 * h && Advance()) { }
        var t0 = k * h;
        var ins = spec.Inputs.Select(p => SignalOf(p.Block, p.Port, "Eingang", "Findop")).ToArray();
        var outs = spec.Outputs.Select(p => SignalOf(p.Block, p.Port, "Ausgang", "Findop")).ToArray();
        var delays = nodes.Where(n => n.Block is IDelayBlock d && d.Delay > 0).ToArray();
        foreach (var d in delays) if (d.LaneCount > 1) throw new SimulationException($"Findop: Totzeit in {d.Id} mit Vektorsignal geht nicht", d.Id);
        var dx = new double[nx];
        Deriv(t0, x, dx);
        try
        {
            var us = spec.Inputs.Select((p, i) => Inject(ins[i].Node, ins[i].Index, true, p.Value)).ToArray();
            var ws = delays.Select(d => Inject(d, d.YOff[0], true, d.Y[d.YOff[0]])).ToArray();
            var free = us.Where((_, i) => !spec.Inputs[i].Known).ToArray();
            // Unbekannte z = [x; freie u; w], Gleichungen F = [x'; y − Ziel; w − Eingang der Totzeit]
            int n = nx + free.Length + ws.Length, m = nx + outs.Length + ws.Length;
            double[] Get()
            {
                var z = new double[n];
                Array.Copy(x, z, nx);
                for (var i = 0; i < free.Length; i++) z[nx + i] = free[i].Value;
                for (var i = 0; i < ws.Length; i++) z[nx + free.Length + i] = ws[i].Value;
                return z;
            }
            void Set(double[] z)
            {
                Array.Copy(z, x, nx);
                for (var i = 0; i < free.Length; i++) free[i].Value = z[nx + i];
                for (var i = 0; i < ws.Length; i++) ws[i].Value = z[nx + free.Length + i];
            }
            double[] F(double[] z)
            {
                Set(z);
                Deriv(t0, x, dx);
                var f = new double[m];
                Array.Copy(dx, f, nx);
                for (var i = 0; i < outs.Length; i++) f[nx + i] = outs[i].Node.Y[outs[i].Index] - spec.Outputs[i].Value;
                for (var i = 0; i < ws.Length; i++) f[nx + outs.Length + i] = ws[i].Value - ((IDelayBlock)delays[i].Block).Undelayed(delays[i].C);
                return f;
            }
            static double Norm(double[] f) => f.Any(double.IsNaN) ? double.PositiveInfinity : f.Sum(v => v * v);
            var z = Get();
            var fz = F(z);
            double cost = Norm(fz), lambda = 1e-3;
            var scale = 1 + z.Concat(spec.Outputs.Select(o => o.Value)).Select(Math.Abs).DefaultIfEmpty(0).Max();
            int iter = 0;
            bool Done(double[] f) => f.All(v => Math.Abs(v) <= spec.Tol * scale);
            // Weiter, solange es besser wird: Tol entscheidet nur über „gefunden“, der Rest wird so klein wie möglich
            while (!fz.All(v => Math.Abs(v) <= 1e-15 * scale) && iter < spec.MaxIterations && double.IsFinite(cost))
            {
                iter++;
                // Jacobi-Matrix: zentral, an Rändern des Definitionsbereichs (NaN) einseitig
                var jac = new double[m][];
                for (var r = 0; r < m; r++) jac[r] = new double[n];
                for (var c = 0; c < n; c++)
                {
                    var step = 1e-7 * Math.Max(1, Math.Abs(z[c]));
                    var zp = (double[])z.Clone(); zp[c] += step; var fp = F(zp);
                    var zm = (double[])z.Clone(); zm[c] -= step; var fm = F(zm);
                    for (var r = 0; r < m; r++)
                    {
                        var d = (fp[r] - fm[r]) / (2 * step);
                        if (double.IsNaN(d)) d = double.IsNaN(fp[r]) ? (fz[r] - fm[r]) / step : (fp[r] - fz[r]) / step;
                        jac[r][c] = double.IsFinite(d) ? d : 0;
                    }
                }
                var jtj = new double[n][]; var g = new double[n];
                for (var i = 0; i < n; i++)
                {
                    jtj[i] = new double[n];
                    for (var j = 0; j < n; j++) { double s = 0; for (var r = 0; r < m; r++) s += jac[r][i] * jac[r][j]; jtj[i][j] = s; }
                    double sg = 0; for (var r = 0; r < m; r++) sg += jac[r][i] * fz[r]; g[i] = -sg;
                }
                var improved = false;
                for (var tries = 0; tries < 30 && !improved; tries++)
                {
                    var a = jtj.Select((row, i) => row.Select((v, j) => i == j ? v + lambda * (v + 1e-9) : v).ToArray()).ToArray();
                    var delta = SolveLinear(a, g);
                    if (delta == null) { lambda *= 10; continue; }
                    var zn = z.Zip(delta, (p, q) => p + q).ToArray();
                    var fn = F(zn);
                    var cn = Norm(fn);
                    if (cn < cost) { z = zn; fz = fn; cost = cn; lambda = Math.Max(lambda / 3, 1e-12); improved = true; }
                    else lambda *= 4;
                }
                if (!improved) break;
            }
            fz = F(z);
            var names = StateNames();
            var dxs = fz.Take(nx).ToArray();
            var unsteady = Enumerable.Range(0, nx).Where(i => Math.Abs(dxs[i]) > 1e-6 * scale).Select(i => names[i]).ToArray();
            // Feld für Feld statt mit Objekt-Initialisierer: In der WebAssembly-Laufzeit (Mono-Interpreter) kamen aus dem
            // Initialisierer mit diesen LINQ-Ausdrücken reproduzierbar Objekte mit null in X, States, U und Delays
            var res = new TrimResult();
            res.X = (double[])x.Clone();
            res.States = names;
            res.Dx = dxs;
            var uv = new double[us.Length]; for (var i = 0; i < us.Length; i++) uv[i] = us[i].Value; res.U = uv;
            var yv = new double[outs.Length]; for (var i = 0; i < outs.Length; i++) yv[i] = outs[i].Node.Y[outs[i].Index]; res.Y = yv;
            var dv = new TrimDelay[delays.Length]; for (var i = 0; i < delays.Length; i++) dv[i] = new TrimDelay { Block = delays[i].Id, Value = ws[i].Value }; res.Delays = dv;
            res.Residual = fz.Select(Math.Abs).DefaultIfEmpty(0).Max(); res.Iterations = iter; res.Converged = Done(fz); res.Time = t0;
            res.Frozen = nodes.Where(nd => nd.HasUpdate && nd.Block is not IDelayBlock).Select(nd => nd.Id).ToArray();
            res.Unsteady = unsteady;
            return res;
        }
        finally
        {
            foreach (var nd in nodes) nd.Inj = null;
        }
    }

    /// <summary>Gauß mit Pivotsuche; null bei singulärer Matrix</summary>
    private static double[]? SolveLinear(double[][] a, double[] b)
    {
        int n = b.Length;
        var m = a.Select((row, i) => row.Append(b[i]).ToArray()).ToArray();
        for (var c = 0; c < n; c++)
        {
            var p = Enumerable.Range(c, n - c).OrderByDescending(i => Math.Abs(m[i][c])).First();
            if (Math.Abs(m[p][c]) < 1e-300) return null;
            (m[c], m[p]) = (m[p], m[c]);
            for (var r = c + 1; r < n; r++)
            {
                var f = m[r][c] / m[c][c];
                if (f != 0) for (var j = c; j <= n; j++) m[r][j] -= f * m[c][j];
            }
        }
        var xs = new double[n];
        for (var r = n - 1; r >= 0; r--)
        {
            double s = m[r][n];
            for (var j = r + 1; j < n; j++) s -= m[r][j] * xs[j];
            xs[r] = s / m[r][r];
        }
        return xs.All(double.IsFinite) ? xs : null;
    }
}
