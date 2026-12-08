// Lehrblöcke nach dem Vorbild von WinFACT BORIS, die Simulink so nicht hat (docs/roadmap.md, „Zweites Vorbild“):
// Lead-/Lag-Glied, Allpass, asymmetrisches PT1, Industrie-PID mit Hand/Automatik, Flip-Flops, Monoflop, Zähler,
// Wahrheitstabelle, steuerbares Abtast-/Halteglied, Statistik und Extremwert. Parameter und Hilfetexte: web/src/engine/library.ts.
// Speicherglieder schalten nur in Hauptschritten: Output rechnet den neuen Zustand aus dem alten und den Eingängen,
// Update übernimmt ihn. Als „wahr“ gilt wie bei den Logikblöcken jeder Wert ungleich 0.
namespace MatPerfekt.Simulation;

internal static class Bit
{
    public static bool On(double v) => v != 0 && !double.IsNaN(v);
    public static bool Rising(double prev, double now) => !On(prev) && On(now);
}

/// <summary>K·(1 + T1·s)/(1 + T2·s): T1 &gt; T2 Vorhalt (Lead), T1 &lt; T2 Verzögerung (Lag)</summary>
internal sealed class LeadLag : SimBlock
{
    private double k, t1, t2;
    public override int States(Resolved r) => 1;
    public override void Bind(Resolved r) { k = r["K"]; t1 = r["T1"]; t2 = r["T2"]; }
    public override void Init(Ctx c) { if (!(c.P("T2") > 0)) throw new Exception("T2 muss größer als 0 sein"); }
    // x = u/(1 + T2·s), y = K·(x + T1·ẋ)
    public override void Output(Ctx c) { double x = c.xs[c.xOff]; c.Y[0] = k * (x + t1 * (c.U[0] - x) / t2); }
    public override void Derivative(Ctx c) => c.dxs[c.xOff] = (c.U[0] - c.xs[c.xOff]) / t2;
}

/// <summary>Allpass 1. Ordnung (1 − T·s)/(1 + T·s) oder 2. Ordnung (1 − 2D·T·s + T²s²)/(1 + 2D·T·s + T²s²): Betrag 1, nur Phase</summary>
internal sealed class Allpass : SimBlock
{
    public override int States(Resolved r) => r["Ordnung"] == 1 ? 2 : 1;
    public override void Init(Ctx c)
    {
        if (!(c.P("T") > 0)) throw new Exception("T muss größer als 0 sein");
        if (c.P("Ordnung") == 1 && !(c.P("D") > 0)) throw new Exception("D muss größer als 0 sein");
    }
    public override void Output(Ctx c)
    {
        double t = c.P("T");
        // 1. Ordnung: 2/(1 + T·s) − 1. 2. Ordnung: 1 − 4D·T·s/N(s), mit x1 = u/N, x2 = ẋ1
        c.Y[0] = c.P("Ordnung") == 1 ? c.U[0] - 4 * c.P("D") * t * c.X[1] : 2 * c.X[0] - c.U[0];
    }
    public override void Derivative(Ctx c)
    {
        double t = c.P("T");
        if (c.P("Ordnung") == 1) { c.Dx[0] = c.X[1]; c.Dx[1] = (c.U[0] - c.X[0] - 2 * c.P("D") * t * c.X[1]) / (t * t); }
        else c.Dx[0] = (c.U[0] - c.X[0]) / t;
    }
}

/// <summary>PT1 mit eigener Zeitkonstante für steigenden und fallenden Ausgang (Aufheizen schnell, Abkühlen langsam)</summary>
internal sealed class AsymPt1 : Continuous
{
    public override void Init(Ctx c) { if (!(c.P("T_auf") > 0 && c.P("T_ab") > 0)) throw new Exception("T_auf und T_ab müssen größer als 0 sein"); c.X[0] = c.P("Anfangswert"); }
    public override void Output(Ctx c) => c.Y[0] = c.X[0];
    public override void Derivative(Ctx c)
    {
        double target = c.P("K") * c.U[0], x = c.X[0];
        c.Dx[0] = (target - x) / (target > x ? c.P("T_auf") : c.P("T_ab"));
    }
}

/// <summary>
/// Industrie-PID (Kompaktregler): Sollwert als Parameter, Hand/Automatik mit stoßfreier Umschaltung, Begrenzung mit
/// Anti-Windup, D-Anteil auf den Istwert (kein Stoß bei Sollwertsprüngen). Eingang: Istwert x; Ausgang: Stellgröße u.
/// </summary>
internal sealed class IndustrialPid : SimBlock
{
    public override int States(Resolved r) => 2;
    public override void Init(Ctx c)
    {
        if (!(c.P("u_max") > c.P("u_min"))) throw new Exception("u_min muss kleiner als u_max sein");
        if (c.P("Tv") > 0 && !(c.P("T1") > 0)) throw new Exception("T1 muss größer als 0 sein, wenn Tv > 0");
        if (c.P("Tn") < 0 || c.P("Tv") < 0) throw new Exception("Tn und Tv dürfen nicht negativ sein (0: Anteil aus)");
        c.X[0] = Js.Clamp(c.P("Handwert"), c.P("u_min"), c.P("u_max")); // stoßfreier Start auch in Automatik ohne Regelabweichung
        fresh = true; // Filter des D-Anteils startet beim ersten Istwert
    }
    private bool fresh;
    private (double p, double d) Pd(Ctx c)
    {
        double s = c.P("Wirkungssinn") == 1 ? -1 : 1, kp = c.P("Kp"), x = c.U[0], e = s * (c.P("Sollwert") - x);
        double xf = c.X[1], tv = c.P("Tv");
        return (kp * e, tv > 0 ? -s * kp * tv * (x - xf) / c.P("T1") : 0);
    }
    public override void Output(Ctx c)
    {
        if (fresh && c.Major) { c.X[1] = c.U[0]; fresh = false; }
        var (p, d) = Pd(c);
        double lo = c.P("u_min"), hi = c.P("u_max");
        if (c.P("Betriebsart") == 1)
        {
            var u = Js.Clamp(c.P("Handwert"), lo, hi);
            if (c.Major) c.X[0] = u - p - d; // I-Anteil folgt: beim Umschalten auf Automatik springt u nicht
            c.Y[0] = u;
        }
        else
        {
            c.Y[0] = Js.Clamp(p + c.X[0] + d, lo, hi);
        }
    }
    public override void Derivative(Ctx c)
    {
        var (p, d) = Pd(c);
        double s = c.P("Wirkungssinn") == 1 ? -1 : 1, e = s * (c.P("Sollwert") - c.U[0]), tn = c.P("Tn"), v = p + c.X[0] + d;
        double di = c.P("Betriebsart") == 1 || !(tn > 0) ? 0 : c.P("Kp") / tn * e;
        if ((v >= c.P("u_max") && di > 0) || (v <= c.P("u_min") && di < 0)) di = 0; // Anti-Windup: Integrator anhalten
        c.Dx[0] = di;
        c.Dx[1] = c.P("Tv") > 0 ? (c.U[0] - c.X[1]) / c.P("T1") : 0;
    }
}

/// <summary>Gemeinsame Form der Speicherglieder: Ausgänge Q und Q̄</summary>
internal abstract class FlipFlop : SimBlock
{
    protected bool q, next;
    protected double clock;
    public override int Outputs(Resolved r) => 2;
    public override void Init(Ctx c) { q = Bit.On(c.P("Startwert")); clock = double.NaN; }
    protected abstract bool Next(Ctx c);
    public override void Output(Ctx c)
    {
        next = Next(c);
        c.Y[0] = next ? 1 : 0;
        c.Y[1] = next ? 0 : 1;
    }
    public override void Update(Ctx c) { q = next; clock = c.U[^1]; }
    /// <summary>Steigende Flanke am Takteingang (letzter Eingang); beim Start keine Flanke</summary>
    protected bool Edge(Ctx c) => !double.IsNaN(clock) && Bit.Rising(clock, c.U[^1]);
}
/// <summary>RS-Flip-Flop (pegelgesteuert); bei S = R = 1 entscheidet der Vorrang</summary>
internal sealed class RsFlipFlop : FlipFlop
{
    public override int Inputs(Resolved r) => 2;
    protected override bool Next(Ctx c)
    {
        bool s = Bit.On(c.U[0]), r = Bit.On(c.U[1]);
        return s && r ? c.P("Vorrang") == 1 : s || (!r && q);
    }
    public override void Update(Ctx c) => q = next;
}
/// <summary>D-Flip-Flop: übernimmt D bei steigender Taktflanke</summary>
internal sealed class DFlipFlop : FlipFlop
{
    public override int Inputs(Resolved r) => 2;
    protected override bool Next(Ctx c) => Edge(c) ? Bit.On(c.U[0]) : q;
}
/// <summary>JK-Flip-Flop: bei steigender Taktflanke J setzt, K löscht, beide schalten um</summary>
internal sealed class JkFlipFlop : FlipFlop
{
    public override int Inputs(Resolved r) => 3;
    protected override bool Next(Ctx c)
    {
        if (!Edge(c)) return q;
        bool j = Bit.On(c.U[0]), k = Bit.On(c.U[1]);
        return j && k ? !q : j || (!k && q);
    }
}

/// <summary>Monoflop: steigende Flanke startet einen Impuls der Dauer T (nachtriggerbar oder nicht)</summary>
internal sealed class Monoflop : SimBlock
{
    private double prev, end, nextEnd;
    public override void Init(Ctx c) { if (!(c.P("Dauer") > 0)) throw new Exception("Dauer muss größer als 0 sein"); prev = double.NaN; end = nextEnd = double.NegativeInfinity; }
    public override void Output(Ctx c)
    {
        bool running = c.T < end - 1e-12, trigger = !double.IsNaN(prev) ? Bit.Rising(prev, c.U[0]) : Bit.On(c.U[0]);
        nextEnd = trigger && (!running || c.P("Nachtriggerbar") == 1) ? c.T + c.P("Dauer") : end;
        c.Y[0] = c.T < nextEnd - 1e-12 ? 1 : 0;
    }
    public override void Update(Ctx c) { end = nextEnd; prev = c.U[0]; }
    public override double NextBreak(Resolved r, double t) => end > t ? end : double.PositiveInfinity;
}

/// <summary>Zähler: steigende Flanken am Zähleingang, optional Rücksetzen (Pegel ≠ 0) am zweiten Eingang</summary>
internal sealed class Counter : SimBlock
{
    private double count, next, prev;
    public override int Inputs(Resolved r) => r["Reset"] > 0 ? 2 : 1;
    public override void Init(Ctx c) { count = c.P("Startwert"); prev = double.NaN; }
    public override void Output(Ctx c)
    {
        next = count;
        if (!double.IsNaN(prev) && Bit.Rising(prev, c.U[0])) next += c.P("Richtung") == 1 ? -1 : 1;
        var m = c.P("Modulo");
        if (m >= 1) next = ((next % m) + m) % m;
        if (c.U.Length > 1 && Bit.On(c.U[1])) next = c.P("Startwert");
        c.Y[0] = next;
    }
    public override void Update(Ctx c) { count = next; prev = c.U[0]; }
}

/// <summary>Universeller Logikbaustein: Ausgang aus der Wahrheitstabelle, Eingang 1 ist das höchstwertige Bit</summary>
internal sealed class TruthTable : SimBlock
{
    public override int Inputs(Resolved r) => (int)Math.Max(1, Math.Min(4, Simulator.JsRound(r["Eingaenge"])));
    public override void Init(Ctx c)
    {
        int n = c.U.Length, need = 1 << n;
        if (c.V("Tabelle").Length != need) throw new Exception($"Die Tabelle braucht {need} Werte (2^{n} Zeilen), hat {c.V("Tabelle").Length}");
    }
    public override void Output(Ctx c)
    {
        var i = 0;
        foreach (var u in c.U) i = i * 2 + (Bit.On(u) ? 1 : 0);
        c.Y[0] = c.V("Tabelle")[i];
    }
}

/// <summary>Steuerbares Abtast-/Halteglied: folgt u, solange s ≠ 0 (Track &amp; Hold), oder tastet bei steigender Flanke von s ab</summary>
internal sealed class SampleHold : SimBlock
{
    private double held, next, prev;
    public override int Inputs(Resolved r) => 2;
    public override void Init(Ctx c) { held = c.P("Anfangswert"); prev = double.NaN; }
    public override void Output(Ctx c)
    {
        bool take = c.P("Modus") == 1 ? (double.IsNaN(prev) ? Bit.On(c.U[1]) : Bit.Rising(prev, c.U[1])) : Bit.On(c.U[1]);
        next = take ? c.U[0] : held;
        c.Y[0] = next;
    }
    public override void Update(Ctx c) { held = next; prev = c.U[1]; }
}

/// <summary>Laufende Statistik seit dem Start (oder dem letzten Rücksetzen), zeitgewichtet mit der Trapezregel</summary>
internal sealed class Statistics : SimBlock
{
    private double t0, tPrev, uPrev, s1, s2;
    private bool started;
    public override int Inputs(Resolved r) => r["Reset"] > 0 ? 2 : 1;
    public override void Init(Ctx c) => started = false;
    private (double mean, double sq) Means(double t, double u)
    {
        if (!started || t <= t0) return (u, u * u);
        double dt = t - tPrev, a = s1 + (uPrev + u) / 2 * dt, b = s2 + (uPrev * uPrev + u * u) / 2 * dt;
        return (a / (t - t0), b / (t - t0));
    }
    public override void Output(Ctx c)
    {
        double u = c.U[0];
        var (m, sq) = Means(c.T, u);
        if (c.U.Length > 1 && Bit.On(c.U[1])) (m, sq) = (u, u * u);
        double var = Math.Max(0, sq - m * m);
        c.Y[0] = (int)c.P("Funktion") switch { 1 => Math.Sqrt(sq), 2 => Math.Sqrt(var), 3 => var, _ => m };
    }
    public override void Update(Ctx c)
    {
        double u = c.U[0], t = c.T;
        if (!started || (c.U.Length > 1 && Bit.On(c.U[1]))) { started = true; t0 = tPrev = t; uPrev = u; s1 = s2 = 0; return; }
        double dt = t - tPrev;
        s1 += (uPrev + u) / 2 * dt; s2 += (uPrev * uPrev + u * u) / 2 * dt;
        tPrev = t; uPrev = u;
    }
}

/// <summary>Extremwertspeicher: Maximum, Minimum oder Spitze-Spitze seit dem Start (oder dem letzten Rücksetzen)</summary>
internal sealed class Extremum : SimBlock
{
    private double max, min, nMax, nMin;
    public override int Inputs(Resolved r) => r["Reset"] > 0 ? 2 : 1;
    public override void Init(Ctx c) { max = double.NegativeInfinity; min = double.PositiveInfinity; }
    public override void Output(Ctx c)
    {
        double u = c.U[0];
        bool reset = c.U.Length > 1 && Bit.On(c.U[1]);
        nMax = reset ? u : Math.Max(max, u); nMin = reset ? u : Math.Min(min, u);
        c.Y[0] = (int)c.P("Funktion") switch { 1 => nMin, 2 => nMax - nMin, _ => nMax };
    }
    public override void Update(Ctx c) { max = nMax; min = nMin; }
}
