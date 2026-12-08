// Hydraulik (isotherme Flüssigkeit) als Domäne der physikalischen Netze (Physical.cs): Potentialgröße Druck in bar
// (gegen den Tank), Flussgröße Volumenstrom in L/min. Diese Einheiten halten die Zahlen im Newton-Verfahren bei 1…1000;
// in SI (Pa, m³/s) lägen sie 12 Zehnerpotenzen auseinander. Wandler rechnen um: F = p·1e5·A, Q = 60 000·A·v,
// M = V·Δp/(20π) mit V in cm³, Q = V·n/1000 mit n in 1/min.
// Vorzeichen wie bei allen Zweipolen: Δp = p(links) − p(rechts), Q fließt links hinein und rechts hinaus.
namespace MatPerfekt.Simulation;

internal static class Hydraulics
{
    public const Domain Hy = Domain.Hydraulic;
    /// <summary>L/min je m³/s</summary>
    public const double LPerMin = 60000;
    /// <summary>Pa je bar</summary>
    public const double Bar = 1e5;

    /// <summary>Kennlinie einer Blende: Q = K·√|Δp|·sign Δp, unter dem Übergangsdruck weich linear (laminar), damit Newton konvergiert</summary>
    public static double Orifice(double k, double dp, double ptr) => k * dp / Math.Pow(dp * dp + ptr * ptr, 0.25);

    /// <summary>Beiwert K der Blende in L/min je √bar aus Fläche (mm²), Durchflusszahl und Dichte (kg/m³)</summary>
    public static double OrificeK(double areaMm2, double cd, double rho) => cd * areaMm2 * 1e-6 * Math.Sqrt(2 * Bar / rho) * LPerMin;
}

/// <summary>Blende (fest oder verstellbar über ein Signal 0…1 auf die Fläche): turbulente Kennlinie mit laminarem Übergang</summary>
internal sealed class HydraulicOrifice(bool variable) : PhysComponent
{
    private double k, ptr, leak;
    public override int SignalIn => variable ? 1 : 0;
    public override Domain[] Left => [Hydraulics.Hy];
    public override Domain[] Right => [Hydraulics.Hy];
    public override void Setup(Resolved r)
    {
        k = Hydraulics.OrificeK(Positive(r, "Flaeche", 10), Positive(r, "Cd", 0.7), Positive(r, "Dichte", 850));
        ptr = Positive(r, "Uebergang", 0.1);
        leak = variable ? Positive(r, "Leckleitwert", 1e-4, zero: true) : 0;
    }
    public override void Eval(PhysEval e)
    {
        var dp = e.E(0) - e.E(1);
        var open = variable ? Math.Clamp(e.Input(0), 0, 1) : 1;
        var q = open * Hydraulics.Orifice(k, dp, ptr) + leak * dp;
        e.Flow(0, q); e.Flow(1, -q);
    }
}

/// <summary>Leitung, laminar nach Hagen-Poiseuille: Q = π·d⁴·Δp/(128·ν·ρ·L)</summary>
internal sealed class HydraulicPipe : PhysComponent
{
    private double g;
    public override Domain[] Left => [Hydraulics.Hy];
    public override Domain[] Right => [Hydraulics.Hy];
    public override void Setup(Resolved r)
    {
        var d = Positive(r, "Durchmesser", 10) * 1e-3;
        var l = Positive(r, "Laenge", 1);
        var nu = Positive(r, "Viskositaet", 46) * 1e-6;
        var rho = Positive(r, "Dichte", 850);
        // m³/(s·Pa) → L/min je bar
        g = Math.PI * Math.Pow(d, 4) / (128 * nu * rho * l) * Hydraulics.Bar * Hydraulics.LPerMin;
    }
    public override void Eval(PhysEval e)
    {
        var q = g * (e.E(0) - e.E(1));
        e.Flow(0, q); e.Flow(1, -q);
    }
}

/// <summary>Volumen (hydraulische Kapazität) gegen den Tank: Q = V/β·dp/dt</summary>
internal sealed class HydraulicVolume : PhysComponent
{
    private double c, p0;
    public override Domain[] Left => [Hydraulics.Hy];
    public override int Internal => 1;
    public override double[] Initial => [p0];
    public override void Setup(Resolved r)
    {
        // V in L, β in bar, dp/dt in bar/s → Q in L/min
        c = Positive(r, "Volumen", 1) / Positive(r, "Kompressionsmodul", 14000) * 60;
        p0 = P(r, "p0", 0);
    }
    public override void Eval(PhysEval e)
    {
        e.Eq(0, e.Z(0) - e.E(0));
        e.Flow(0, c * e.Dz(0));
    }
}

/// <summary>
/// Druckbegrenzungsventil (links Zulauf P, rechts Tank T): öffnet ab dem Einstelldruck und lässt den Nennvolumenstrom
/// bei Einstelldruck + Regelbereich durch (Kennlinie linear wie bei einem direktgesteuerten Ventil), darunter Leckage
/// </summary>
internal sealed class ReliefValve : PhysComponent
{
    private double set, band, qn, leak;
    public override Domain[] Left => [Hydraulics.Hy];
    public override Domain[] Right => [Hydraulics.Hy];
    public override void Setup(Resolved r)
    {
        set = Positive(r, "Einstelldruck", 100); band = Positive(r, "Regelbereich", 5);
        qn = Positive(r, "Nennvolumenstrom", 50); leak = Positive(r, "Leckleitwert", 1e-4, zero: true);
    }
    public override void Eval(PhysEval e)
    {
        var dp = e.E(0) - e.E(1);
        var q = leak * dp + (dp > set ? qn * (dp - set) / band : 0);
        e.Flow(0, q); e.Flow(1, -q);
    }
}

/// <summary>Rückschlagventil: lässt von links nach rechts durch, sobald Δp den Öffnungsdruck übersteigt</summary>
internal sealed class CheckValve : PhysComponent
{
    private double crack, g, leak;
    public override Domain[] Left => [Hydraulics.Hy];
    public override Domain[] Right => [Hydraulics.Hy];
    public override void Setup(Resolved r)
    {
        crack = Positive(r, "Oeffnungsdruck", 0.5, zero: true); g = Positive(r, "Leitwert", 10);
        leak = Positive(r, "Leckleitwert", 1e-4, zero: true);
    }
    public override void Eval(PhysEval e)
    {
        var dp = e.E(0) - e.E(1);
        var q = leak * dp + (dp > crack ? g * (dp - crack) : 0);
        e.Flow(0, q); e.Flow(1, -q);
    }
}

/// <summary>
/// 4/3-Wegeventil mit gesperrter Mitte: links P und T, rechts A und B, Signal u (−1…1) ist der Schieberweg.
/// u &gt; 0: P→A und B→T, u &lt; 0: P→B und A→T. Jede Steuerkante ist eine Blende, die bei voller Öffnung den
/// Nennvolumenstrom bei Nenndruckdifferenz durchlässt (Datenblatt: z. B. 40 L/min bei 35 bar je Kante)
/// </summary>
internal sealed class DirectionalValve43 : PhysComponent
{
    private double k, ptr, leak;
    public override int SignalIn => 1;
    public override Domain[] Left => [Hydraulics.Hy, Hydraulics.Hy];
    public override Domain[] Right => [Hydraulics.Hy, Hydraulics.Hy];
    public override void Setup(Resolved r)
    {
        k = Positive(r, "Nennvolumenstrom", 40) / Math.Sqrt(Positive(r, "Nenndruck", 35));
        ptr = Positive(r, "Uebergang", 0.1);
        leak = Positive(r, "Leckleitwert", 1e-4, zero: true);
    }
    public override void Eval(PhysEval e)
    {
        double pP = e.E(0), pT = e.E(1), pA = e.E(2), pB = e.E(3);
        var u = Math.Clamp(e.Input(0), -1, 1);
        double a = Math.Max(u, 0), b = Math.Max(-u, 0);
        double Edge(double open, double dp) => open * Hydraulics.Orifice(k, dp, ptr) + leak * dp;
        var qPA = Edge(a, pP - pA); var qBT = Edge(a, pB - pT);
        var qPB = Edge(b, pP - pB); var qAT = Edge(b, pA - pT);
        e.Flow(0, qPA + qPB); e.Flow(1, -qBT - qAT);
        e.Flow(2, qAT - qPA); e.Flow(3, qBT - qPB);
    }
}

/// <summary>
/// Hydraulikzylinder. Links die Kammern (A Kolbenseite, beim doppeltwirkenden B Ringseite), rechts Stange und Gehäuse.
/// x: Ausfahrweg (0…Hub), v = v(Stange) − v(Gehäuse). Die Kammern sind kompressibel: Q_A = 60 000·A_A·v + (V_tot + A_A·x)/β·ṗ_A·60.
/// Kraft auf die Stange F = 1e5·(p_A·A_A − p_B·A_B), an den Enden ein Anschlag (steife Feder mit Dämpfer)
/// </summary>
internal sealed class HydraulicCylinder(bool doubleActing) : PhysComponent
{
    private double aA, aB, stroke, x0, v0, beta, stopK, stopB;
    private int Chambers => doubleActing ? 2 : 1;
    public override Domain[] Left => doubleActing ? [Hydraulics.Hy, Hydraulics.Hy] : [Hydraulics.Hy];
    public override Domain[] Right => [Domain.Translational, Domain.Translational];
    // x und je Kammer der Druck als Zustand (für ṗ)
    public override int Internal => 1 + Chambers;
    public override double[] Initial => doubleActing ? [x0, 0, 0] : [x0, 0];
    public override void Setup(Resolved r)
    {
        aA = Positive(r, "Kolbenflaeche", 20) * 1e-4;
        aB = doubleActing ? Positive(r, "Ringflaeche", 10) * 1e-4 : 0;
        stroke = Positive(r, "Hub", 0.5);
        x0 = P(r, "x0", 0);
        v0 = Positive(r, "Totvolumen", 0.05, zero: true);
        beta = Positive(r, "Kompressionsmodul", 14000);
        stopK = Positive(r, "Anschlagsteifigkeit", 1e8); stopB = Positive(r, "Anschlagdaempfung", 1e5, zero: true);
        if (x0 < 0 || x0 > stroke) throw new Exception("x0 muss zwischen 0 und dem Hub liegen");
    }
    public override void Eval(PhysEval e)
    {
        int rod = Chambers, house = Chambers + 1;
        var v = e.E(rod) - e.E(house);
        var x = e.Z(0);
        e.Eq(0, e.Dz(0) - v);
        // Kammer A
        e.Eq(1, e.Z(1) - e.E(0));
        var qA = Hydraulics.LPerMin * aA * v + (v0 + aA * Math.Max(x, 0)) / 1000 / beta * e.Dz(1) * 60;
        e.Flow(0, qA);
        var f = Hydraulics.Bar * aA * e.E(0);
        if (doubleActing)
        {
            e.Eq(2, e.Z(2) - e.E(1));
            var qB = -Hydraulics.LPerMin * aB * v + (v0 + aB * Math.Max(stroke - x, 0)) / 1000 / beta * e.Dz(2) * 60;
            e.Flow(1, qB);
            f -= Hydraulics.Bar * aB * e.E(1);
        }
        // Anschläge: nur bei Eindringen, Dämpfung nur in Richtung des Eindringens
        if (x < 0) f += -stopK * x - stopB * Math.Min(v, 0);
        else if (x > stroke) f += -stopK * (x - stroke) - stopB * Math.Max(v, 0);
        // F schiebt die Stange hinaus: Fluss in die Stange −F, ins Gehäuse +F (wie das Moment des Motors)
        e.Flow(rod, -f); e.Flow(house, f);
    }
}

/// <summary>
/// Konstantpumpe bzw. Konstantmotor mit Fördervolumen V (cm³/U). Pumpe: links Welle (gegen die Referenz) und Saugseite,
/// rechts Druckseite; Q = V·n·η_vol − Leckage. Motor: links Zulauf A, rechts Ablauf B und Welle; die Welle treibt das Netz.
/// Moment M = V·Δp/(20π) (Pumpe: durch η_mech mehr, Motor: mal η_mech weniger)
/// </summary>
internal sealed class HydraulicMachine(bool motor) : PhysComponent
{
    private double vg, leak, etaM;
    public override Domain[] Left => motor ? [Hydraulics.Hy] : [Domain.Rotational, Hydraulics.Hy];
    public override Domain[] Right => motor ? [Hydraulics.Hy, Domain.Rotational] : [Hydraulics.Hy];
    public override void Setup(Resolved r)
    {
        vg = Positive(r, "Foerdervolumen", 10);
        leak = Positive(r, "Leckleitwert", 0.01, zero: true);
        etaM = Positive(r, "Wirkungsgrad", 1);
        if (etaM > 1) throw new Exception("Wirkungsgrad muss zwischen 0 und 1 liegen");
    }
    public override void Eval(PhysEval e)
    {
        int shaft = motor ? 2 : 0, inl = motor ? 0 : 1, outl = motor ? 1 : 2;
        var w = e.E(shaft);
        var qGeo = vg * w / (2 * Math.PI) * 60 / 1000;
        var dp = motor ? e.E(inl) - e.E(outl) : e.E(outl) - e.E(inl);
        var torque = vg * dp / (20 * Math.PI);
        if (motor)
        {
            var q = qGeo + leak * dp;
            e.Flow(inl, q); e.Flow(outl, -q);
            e.Flow(shaft, -torque * etaM);
        }
        else
        {
            var q = qGeo - leak * dp;
            e.Flow(inl, q); e.Flow(outl, -q);
            e.Flow(shaft, torque / etaM);
        }
    }
}
