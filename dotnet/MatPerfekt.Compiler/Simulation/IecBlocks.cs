// Standard-Funktionsbausteine der SPS nach IEC 61131-3: Zeitglieder TON, TOF, TP, Flankenerkennung R_TRIG/F_TRIG und Zähler CTU, CTD, CTUD.
// Wie die Speicherglieder in BorisBlocks.cs schalten sie nur in Hauptschritten: Output rechnet den neuen Zustand aus dem
// alten und den Eingängen, Update übernimmt ihn. Ein Hauptschritt entspricht einem SPS-Zyklus. Als „wahr“ gilt jeder Wert ≠ 0.
// Parameter und Hilfetexte: web/src/engine/library.ts.
namespace MatPerfekt.Simulation;

/// <summary>
/// Zeitglied nach IEC 61131-3 mit Eingang IN und Ausgängen Q und ET (abgelaufene Zeit in s, höchstens PT).
/// TON: Q wird 1, wenn IN ununterbrochen PT lang 1 war. TOF: Q folgt IN sofort und fällt PT nach dem Abfallen von IN ab.
/// TP: steigende Flanke an IN startet einen Impuls der Länge PT, IN wird währenddessen nicht beachtet.
/// </summary>
internal sealed class IecTimer(IecTimer.Kind kind) : SimBlock
{
    public enum Kind { On, Off, Pulse }
    private const double Eps = 1e-12;
    // start: Beginn der laufenden Zeit (NaN: keine); prev: IN im letzten Hauptschritt; q: Ausgang im letzten Hauptschritt
    private double start, nextStart, prev;
    private bool q, nextQ;

    public override int Outputs(Resolved r) => 2;
    public override void Init(Ctx c)
    {
        if (!(c.P("PT") >= 0)) throw new Exception("PT darf nicht negativ sein");
        start = nextStart = prev = double.NaN;
        q = nextQ = false;
    }

    public override void Output(Ctx c)
    {
        double pt = c.P("PT"), t = c.T;
        bool on = Bit.On(c.U[0]);
        double et;
        switch (kind)
        {
            case Kind.On:
                nextStart = on ? (double.IsNaN(start) ? t : start) : double.NaN;
                et = on ? Math.Min(t - nextStart, pt) : 0;
                nextQ = on && t - nextStart >= pt - Eps;
                break;
            case Kind.Off:
                if (on) { nextStart = double.NaN; nextQ = true; et = 0; break; }
                // IN ist 0: Nachlauf starten, wenn Q noch 1 ist; nach Ablauf bleibt ET = PT stehen bis zum nächsten IN = 1
                nextStart = double.IsNaN(start) ? (q ? t : double.NaN) : start;
                et = double.IsNaN(nextStart) ? 0 : Math.Min(t - nextStart, pt);
                nextQ = !double.IsNaN(nextStart) && t - nextStart < pt - Eps;
                break;
            default:
                bool running = !double.IsNaN(start) && t - start < pt - Eps;
                bool rising = on && !Bit.On(prev);   // beim Start zählt IN = 1 als Flanke
                nextStart = running ? start : rising ? t : on ? start : double.NaN;
                nextQ = !double.IsNaN(nextStart) && t - nextStart < pt - Eps;
                et = double.IsNaN(nextStart) ? 0 : Math.Min(t - nextStart, pt);
                break;
        }
        c.Y[0] = nextQ ? 1 : 0;
        c.Y[1] = et;
    }

    public override void Update(Ctx c) { start = nextStart; q = nextQ; prev = c.U[0]; }
    public override double NextBreak(Resolved r, double t)
    {
        double end = start + r["PT"];
        return !double.IsNaN(start) && end > t ? end : double.PositiveInfinity;
    }
}

/// <summary>Flankenerkennung (R_TRIG, F_TRIG oder beide): Ausgang für genau einen Hauptschritt 1, wenn der Eingang umschaltet</summary>
internal sealed class EdgeDetect : SimBlock
{
    private double prev;
    public override void Init(Ctx c) => prev = 0;   // wie R_TRIG: IN = 1 beim Start ist eine steigende Flanke
    public override void Output(Ctx c)
    {
        bool was = Bit.On(prev), now = Bit.On(c.U[0]);
        int mode = (int)c.P("Flanke");
        bool edge = mode switch { 1 => was && !now, 2 => was != now, _ => !was && now };
        c.Y[0] = edge ? 1 : 0;
    }
    public override void Update(Ctx c) => prev = c.U[0];
}

/// <summary>
/// Zähler nach IEC 61131-3. CTU (CU, R): zählt steigende Flanken aufwärts, Q = CV ≥ PV, R setzt auf 0. CTD (CD, LD): zählt
/// abwärts, Q = CV ≤ 0, LD lädt PV. CTUD (CU, CD, R, LD): beides mit QU und QD; Flanken an CU und CD im selben Zyklus
/// heben sich auf. R und LD wirken als Pegel, R hat Vorrang. CV ist wie ein INT auf −32768 … 32767 begrenzt.
/// </summary>
internal sealed class IecCounter(IecCounter.Kind kind) : SimBlock
{
    public enum Kind { Up, Down, UpDown }
    private double cv, next, prevUp, prevDown;

    public override int Inputs(Resolved r) => kind == Kind.UpDown ? 4 : 2;
    public override int Outputs(Resolved r) => kind == Kind.UpDown ? 3 : 2;
    public override void Init(Ctx c) => cv = next = prevUp = prevDown = 0;   // CU = 1 beim Start ist eine Flanke (R_TRIG)

    public override void Output(Ctx c)
    {
        bool up = kind != Kind.Down && Bit.Rising(prevUp, c.U[0]);
        bool down = kind != Kind.Up && Bit.Rising(prevDown, c.U[kind == Kind.UpDown ? 1 : 0]);
        bool reset = kind switch { Kind.Up => Bit.On(c.U[1]), Kind.UpDown => Bit.On(c.U[2]), _ => false };
        bool load = kind switch { Kind.Down => Bit.On(c.U[1]), Kind.UpDown => Bit.On(c.U[3]), _ => false };
        double pv = c.P("PV");
        next = reset ? 0 : load ? pv : Math.Clamp(cv + (up ? 1 : 0) - (down ? 1 : 0), -32768, 32767);
        double full = next >= pv ? 1 : 0, empty = next <= 0 ? 1 : 0;
        c.Y[0] = kind == Kind.Down ? empty : full;
        if (kind == Kind.UpDown) c.Y[1] = empty;
        c.Y[^1] = next;
    }

    public override void Update(Ctx c)
    {
        cv = next;
        prevUp = c.U[0];
        prevDown = c.U[kind == Kind.UpDown ? 1 : 0];
    }
}
