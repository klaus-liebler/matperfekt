// Antriebsstrang als Bauteile der physikalischen Netze (Physical.cs), Domänen Mechanik rotatorisch und translatorisch
// wie Simscape Driveline: Kupplung, Bremse, Schaltgetriebe, Differential, Reifen (Magic Formula längs), Fahrzeug (längs),
// Verbrennungsmotor nach Kennlinie, Elektromotor mit Moment- und Leistungsgrenze.
// Reibung (Kupplung, Bremse) ist wie bei der Reibung (PhysicalLibrary.cs) mit tanh geglättet: Im Haften bleibt ein sehr
// kleiner Schlupf. Der implizite Netzlöser verträgt die steile Kennlinie.
namespace MatPerfekt.Simulation;

internal static class Driveline
{
    /// <summary>Lineare Interpolation in einer Tabelle, außerhalb der Randwert</summary>
    public static double Interp(double[] x, double[] y, double v)
    {
        if (v <= x[0]) return y[0];
        if (v >= x[^1]) return y[^1];
        int k = 1;
        while (x[k] < v) k++;
        return y[k - 1] + (y[k] - y[k - 1]) * (v - x[k - 1]) / (x[k] - x[k - 1]);
    }

    public static double[] Vec(Resolved r, string name, double[] fallback) => r.V.TryGetValue(name, out var v) && v.Length > 0 ? v : fallback;

    public static void Table(double[] x, double[] y, string what)
    {
        if (x.Length < 2 || x.Length != y.Length) throw new Exception($"{what}: Drehzahl und Moment brauchen gleich viele Stützpunkte (mindestens 2)");
        for (int k = 1; k < x.Length; k++) if (!(x[k] > x[k - 1])) throw new Exception($"{what}: Drehzahlen müssen streng steigen");
    }
}

/// <summary>Kupplung: Eingang 0…1 (Anpressung) mal übertragbares Moment, Reibmoment = u·M_max·tanh(Δω/ω_s)</summary>
internal sealed class Clutch : PhysComponent
{
    private double tmax, wth, drag;
    public override int SignalIn => 1;
    public override Domain[] Left => [Domain.Rotational];
    public override Domain[] Right => [Domain.Rotational];
    public override void Setup(Resolved r)
    {
        tmax = Positive(r, "Moment", 200); wth = Positive(r, "Schwelle", 0.01); drag = Positive(r, "Schleppverlust", 0, zero: true);
    }
    public override void Eval(PhysEval e)
    {
        var dw = e.E(0) - e.E(1);
        var t = Math.Clamp(e.Input(0), 0, 1) * tmax * Math.Tanh(dw / wth) + drag * dw;
        e.Flow(0, t); e.Flow(1, -t);
    }
}

/// <summary>Bremse gegen das Gehäuse: Eingang 0…1 mal Bremsmoment, M = u·M_max·tanh(ω/ω_s)</summary>
internal sealed class Brake : PhysComponent
{
    private double tmax, wth;
    public override int SignalIn => 1;
    public override Domain[] Left => [Domain.Rotational];
    public override void Setup(Resolved r) { tmax = Positive(r, "Moment", 1000); wth = Positive(r, "Schwelle", 0.01); }
    public override void Eval(PhysEval e) => e.Flow(0, Math.Clamp(e.Input(0), 0, 1) * tmax * Math.Tanh(e.E(0) / wth));
}

/// <summary>
/// Schaltgetriebe: Eingang Gang (1, 2, …; 0 oder außerhalb: Leerlauf), Übersetzung i = ω_links/ω_rechts aus der Liste.
/// Im Leerlauf überträgt es kein Moment. Die Eingangswelle hat eine Trägheit J: Sonst wäre sie bei offener Kupplung im
/// Leerlauf unbestimmt (auch vor dem ersten Schritt, solange der Gang noch 0 ist). Ein Gangwechsel unter Last ist ein Stoß
/// </summary>
internal sealed class Gearbox : PhysComponent
{
    private double[] ratios = [];
    private double eta, j;
    public override int SignalIn => 1;
    public override Domain[] Left => [Domain.Rotational];
    public override Domain[] Right => [Domain.Rotational];
    // Moment der Übersetzung, Drehzahl der Eingangswelle (Zustand der Trägheit)
    public override int Internal => 2;
    public override double[] Initial => [double.NaN, 0];
    public override void Setup(Resolved r)
    {
        ratios = Driveline.Vec(r, "Uebersetzungen", [3.5, 2, 1.4, 1]);
        if (ratios.Any(x => x == 0 || !double.IsFinite(x))) throw new Exception("Uebersetzungen dürfen nicht 0 sein");
        eta = Positive(r, "Wirkungsgrad", 1);
        if (eta > 1) throw new Exception("Wirkungsgrad muss zwischen 0 und 1 liegen");
        j = Positive(r, "J", 0.01);
    }
    public override void Eval(PhysEval e)
    {
        e.Eq(1, e.Z(1) - e.E(0));
        var shaft = j * e.Dz(1);
        var g = (int)Math.Round(e.Input(0));
        if (g < 1 || g > ratios.Length) { e.Eq(0, e.Z(0)); e.Flow(0, shaft); return; }
        var i = ratios[g - 1];
        e.Eq(0, e.E(0) - i * e.E(1));
        // Wirkungsgrad im Zugbetrieb (Moment vom Eingang zum Ausgang), im Schub umgekehrt
        var z = e.Z(0);
        var out_ = z * (z * e.E(0) >= 0 ? eta : 1 / eta);
        e.Flow(0, z + shaft); e.Flow(1, -i * out_);
    }
}

/// <summary>Differential mit Ausgleich: ω_ein = n·(ω_l + ω_r)/2, beide Seiten bekommen n·M_ein/2 (offenes Differential)</summary>
internal sealed class Differential : PhysComponent
{
    private double n;
    public override Domain[] Left => [Domain.Rotational];
    public override Domain[] Right => [Domain.Rotational, Domain.Rotational];
    public override int Internal => 1;
    public override void Setup(Resolved r)
    {
        n = P(r, "Uebersetzung", 3.5);
        if (n == 0 || !double.IsFinite(n)) throw new Exception("Uebersetzung darf nicht 0 sein");
    }
    public override void Eval(PhysEval e)
    {
        e.Eq(0, e.E(0) - n * (e.E(1) + e.E(2)) / 2);
        e.Flow(0, e.Z(0)); e.Flow(1, -n * e.Z(0) / 2); e.Flow(2, -n * e.Z(0) / 2);
    }
}

/// <summary>
/// Reifen längs nach Pacejka (Magic Formula): links die Radnabe (ω gegen die Referenz), rechts das Fahrzeug (v).
/// Schlupf κ = (ω·r − v)/max(|v|, v_min), F = F_z·D·sin(C·atan(Bκ − E(Bκ − atan Bκ))). Das Rad spürt −F·r
/// </summary>
internal sealed class Tire : PhysComponent
{
    private double radius, fz, b, c, d, e_, vmin;
    public override Domain[] Left => [Domain.Rotational];
    public override Domain[] Right => [Domain.Translational];
    public override void Setup(Resolved r)
    {
        radius = Positive(r, "Radius", 0.3); fz = Positive(r, "Radlast", 3000, zero: true);
        b = Positive(r, "B", 10); c = Positive(r, "C", 1.9); d = Positive(r, "D", 1); e_ = P(r, "E", 0.97);
        vmin = Positive(r, "vmin", 0.5);
    }
    public static double Force(double fz, double b, double c, double d, double e, double kappa)
    {
        var bk = b * kappa;
        return fz * d * Math.Sin(c * Math.Atan(bk - e * (bk - Math.Atan(bk))));
    }
    public override void Eval(PhysEval e)
    {
        var w = e.E(0); var v = e.E(1);
        var kappa = (w * radius - v) / Math.Max(Math.Abs(v), vmin);
        var f = Force(fz, b, c, d, e_, kappa);
        e.Flow(0, f * radius); e.Flow(1, -f);
    }
}

/// <summary>
/// Fahrzeug längs: Masse mit Roll-, Luft- und Steigungswiderstand gegen die Referenz.
/// m·dv/dt = F − m·g·(f_R·cos α·tanh(v/0,1) + sin α) − ½ρ·c_w·A·v·|v|
/// </summary>
internal sealed class VehicleBody : PhysComponent
{
    private double m, cwa, fr, grade, rho, v0;
    public override Domain[] Left => [Domain.Translational];
    public override int Internal => 1;
    public override double[] Initial => [v0];
    public override void Setup(Resolved r)
    {
        m = Positive(r, "Masse", 1200); cwa = Positive(r, "cwA", 0.7, zero: true); fr = Positive(r, "Rollwiderstand", 0.012, zero: true);
        grade = Math.Atan(P(r, "Steigung", 0) / 100); rho = Positive(r, "Luftdichte", 1.2); v0 = P(r, "v0", 0);
    }
    public override void Eval(PhysEval e)
    {
        e.Eq(0, e.Z(0) - e.E(0));
        var v = e.Z(0);
        var res = m * 9.81 * (fr * Math.Cos(grade) * Math.Tanh(v / 0.1) + Math.Sin(grade)) + 0.5 * rho * cwa * v * Math.Abs(v);
        e.Flow(0, m * e.Dz(0) + res);
    }
}

/// <summary>
/// Verbrennungsmotor nach Kennlinie (wie Generic Engine): Eingang Fahrpedal 0…1, Moment = u·M_voll(n) − M_schlepp(n),
/// Volllastkurve als Tabelle über n in 1/min, Schleppmoment linear in n. Läuferträgheit J. Unter der Abwürgedrehzahl kein Moment
/// (die 100 1/min darüber steigt es linear an).
/// Ausgänge: Drehzahl in 1/min und Leistung in kW
/// </summary>
internal sealed class Engine : PhysComponent
{
    private double[] speeds = [], torques = [];
    private double drag, j, stall, w0;
    public override int SignalIn => 1;
    public override int SignalOut => 2;
    public override Domain[] Left => [Domain.Rotational];
    public override int Internal => 1;
    public override double[] Initial => [w0];
    public override void Setup(Resolved r)
    {
        speeds = Driveline.Vec(r, "Drehzahlen", [800, 1200, 1600, 2000, 2400]);
        torques = Driveline.Vec(r, "Volllastmoment", [350, 450, 480, 450, 380]);
        Driveline.Table(speeds, torques, "Volllastkurve");
        drag = Positive(r, "Schleppmoment", 40, zero: true);
        j = Positive(r, "J", 0.5); stall = Positive(r, "Abwuergedrehzahl", 500, zero: true);
        w0 = P(r, "n0", 800) * Math.PI / 30;
    }
    public override void Eval(PhysEval e)
    {
        e.Eq(0, e.Z(0) - e.E(0));
        var w = e.Z(0); var n = w * 30 / Math.PI;
        var u = Math.Clamp(e.Input(0), 0, 1);
        // Unter der Abwürgedrehzahl kein Moment, darüber in 100 1/min auf die Volllastkurve (stetig, sonst springt Newton hin und her)
        var full = Math.Clamp((n - stall) / 100, 0, 1) * Driveline.Interp(speeds, torques, n);
        // Schleppmoment wächst linear bis zur Nenndrehzahl (letzter Stützpunkt) und dreht mit der Drehrichtung
        var t = u * full - drag * Math.Clamp(n / speeds[^1], -1, 1);
        e.Flow(0, j * e.Dz(0) - t);
        e.Output(0, n); e.Output(1, t * w / 1000);
    }
}

/// <summary>
/// Elektromotor mit Umrichter (wie Simscape Motor &amp; Drive): Eingang Sollmoment in N·m, begrenzt auf ±M_max und
/// ±P_max/|ω|. Ausgang elektrische Leistung in kW (motorisch durch η geteilt, generatorisch mal η). Läuferträgheit J
/// </summary>
internal sealed class ElectricMotor : PhysComponent
{
    private double tmax, pmax, eta, j, w0;
    public override int SignalIn => 1;
    public override int SignalOut => 1;
    public override Domain[] Left => [Domain.Rotational];
    public override int Internal => 1;
    public override double[] Initial => [w0];
    public override void Setup(Resolved r)
    {
        tmax = Positive(r, "Maximalmoment", 200); pmax = Positive(r, "Maximalleistung", 80) * 1000;
        eta = Positive(r, "Wirkungsgrad", 0.9); j = Positive(r, "J", 0.02, zero: true); w0 = P(r, "w0", 0);
        if (eta > 1) throw new Exception("Wirkungsgrad muss zwischen 0 und 1 liegen");
    }
    public override void Eval(PhysEval e)
    {
        e.Eq(0, e.Z(0) - e.E(0));
        var w = e.Z(0);
        var limit = Math.Min(tmax, pmax / Math.Max(Math.Abs(w), 1e-6));
        var t = Math.Clamp(e.Input(0), -limit, limit);
        e.Flow(0, j * e.Dz(0) - t);
        var pm = t * w;
        e.Output(0, (pm >= 0 ? pm / eta : pm * eta) / 1000);
    }
}
