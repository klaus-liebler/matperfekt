// Bauteile der physikalischen Modellierung (siehe Physical.cs). Vorzeichen wie bei Simscape-Zweipolen: Die Potentialgröße
// über dem Bauteil ist v = E(links) − E(rechts), der Fluss f geht links hinein und rechts hinaus. Quellen und Sensoren
// beziehen sich auf rechts gegen links: Eine Spannungsquelle setzt E(rechts) − E(links) = U (Plus rechts), eine
// Stromquelle schiebt I rechts ins Netz, ein Sensor misst E(rechts) − E(links) bzw. den Fluss von links nach rechts.
// Mit der Referenz links treibt eine Quelle also das Netz rechts von ihr in positiver Richtung.
namespace MatPerfekt.Simulation;

internal static class PhysicalLibrary
{
    private static readonly Domain El = Domain.Electrical, Rot = Domain.Rotational, Tr = Domain.Translational, Hy = Domain.Hydraulic;

    public static readonly Dictionary<string, Func<PhysComponent>> Types = new()
    {
        // Elektrik
        ["ElectricalReference"] = () => new PhysicalReference(El),
        ["Resistor"] = () => new Damper(El, "R", 1, inverse: true),
        ["Capacitor"] = () => new Storage(El, "C", 1e-6, "v0", parallel: true),
        ["Inductor"] = () => new Storage(El, "L", 1e-3, "i0", parallel: false),
        ["VoltageSourceDC"] = () => new EffortSource(El, "U", controlled: false),
        ["CurrentSourceDC"] = () => new FlowSource(El, "I", controlled: false),
        ["ControlledVoltageSource"] = () => new EffortSource(El, "", controlled: true),
        ["ControlledCurrentSource"] = () => new FlowSource(El, "", controlled: true),
        ["VoltageSensor"] = () => new EffortSensor(El, integrate: false),
        ["CurrentSensor"] = () => new FlowSensor(El),
        ["Diode"] = () => new Diode(),
        ["ElectricalSwitch"] = () => new ElectricalSwitch(),
        // Mechanik rotatorisch
        ["RotationalReference"] = () => new PhysicalReference(Rot),
        ["Inertia"] = () => new Mass(Rot, "J", 0.01, "w0"),
        ["RotationalSpring"] = () => new Storage(Rot, "k", 10, "phi0", parallel: false, spring: true),
        ["RotationalDamper"] = () => new Damper(Rot, "b", 0.01, inverse: false),
        ["RotationalFriction"] = () => new Friction(Rot),
        ["TorqueSource"] = () => new FlowSource(Rot, "", controlled: true),
        ["AngularVelocitySource"] = () => new EffortSource(Rot, "", controlled: true),
        ["RotationalMotionSensor"] = () => new EffortSensor(Rot, integrate: true),
        ["TorqueSensor"] = () => new FlowSensor(Rot),
        ["Gear"] = () => new Gear(),
        // Mechanik translatorisch
        ["TranslationalReference"] = () => new PhysicalReference(Tr),
        ["Mass"] = () => new Mass(Tr, "m", 1, "v0"),
        ["TranslationalSpring"] = () => new Storage(Tr, "k", 100, "x0", parallel: false, spring: true),
        ["TranslationalDamper"] = () => new Damper(Tr, "b", 1, inverse: false),
        ["TranslationalFriction"] = () => new Friction(Tr),
        ["ForceSource"] = () => new FlowSource(Tr, "", controlled: true),
        ["VelocitySource"] = () => new EffortSource(Tr, "", controlled: true),
        ["TranslationalMotionSensor"] = () => new EffortSensor(Tr, integrate: true),
        ["ForceSensor"] = () => new FlowSensor(Tr),
        // Hydraulik (Hydraulics.cs): Druck in bar, Volumenstrom in L/min
        ["HydraulicReference"] = () => new PhysicalReference(Hy),
        ["HydraulicPressureSource"] = () => new EffortSource(Hy, "p", controlled: false, fallback: 100),
        ["ControlledPressureSource"] = () => new EffortSource(Hy, "", controlled: true),
        ["HydraulicFlowSource"] = () => new FlowSource(Hy, "Q", controlled: false, fallback: 10),
        ["ControlledHydraulicFlowSource"] = () => new FlowSource(Hy, "", controlled: true),
        ["PressureSensor"] = () => new EffortSensor(Hy, integrate: false),
        ["HydraulicFlowSensor"] = () => new FlowSensor(Hy),
        ["Orifice"] = () => new HydraulicOrifice(variable: false),
        ["VariableOrifice"] = () => new HydraulicOrifice(variable: true),
        ["HydraulicPipe"] = () => new HydraulicPipe(),
        ["HydraulicVolume"] = () => new HydraulicVolume(),
        ["ReliefValve"] = () => new ReliefValve(),
        ["CheckValve"] = () => new CheckValve(),
        ["DirectionalValve43"] = () => new DirectionalValve43(),
        ["DoubleActingCylinder"] = () => new HydraulicCylinder(doubleActing: true),
        ["SingleActingCylinder"] = () => new HydraulicCylinder(doubleActing: false),
        ["HydraulicPump"] = () => new HydraulicMachine(motor: false),
        ["HydraulicMotor"] = () => new HydraulicMachine(motor: true),
        // Antriebsstrang (Driveline.cs)
        ["Clutch"] = () => new Clutch(),
        ["Brake"] = () => new Brake(),
        ["Gearbox"] = () => new Gearbox(),
        ["Differential"] = () => new Differential(),
        ["Tire"] = () => new Tire(),
        ["VehicleBody"] = () => new VehicleBody(),
        ["Engine"] = () => new Engine(),
        ["ElectricMotor"] = () => new ElectricMotor(),
        // Wandler und Verbinder
        ["DCMotor"] = () => new DcMotor(),
        ["WheelAxle"] = () => new WheelAxle(),
        ["PhysicalNode"] = () => new PhysicalJunction(),
    };
}

/// <summary>Referenz (elektrische Masse, mechanische Referenz): Potential 0. Wird beim Umbau zum festen Knoten</summary>
internal sealed class PhysicalReference(Domain d) : PhysComponent
{
    public override Domain[] Left => [d];
    public override void Eval(PhysEval e) { }
}

/// <summary>Verbindungspunkt: linker und rechter Anschluss sind derselbe Knoten (für Verzweigungen im Editor)</summary>
internal sealed class PhysicalJunction : PhysComponent
{
    public override Domain[] Left => [Domain.Any];
    public override Domain[] Right => [Domain.Any];
    public override void Eval(PhysEval e) { }
}

/// <summary>Widerstand, Dämpfer: f = v/R bzw. f = b·v</summary>
internal sealed class Damper(Domain d, string name, double fallback, bool inverse) : PhysComponent
{
    private double g;
    public override Domain[] Left => [d];
    public override Domain[] Right => [d];
    public override void Setup(Resolved r)
    {
        var v = Positive(r, name, fallback, zero: !inverse);
        g = inverse ? 1 / v : v;
    }
    public override void Eval(PhysEval e)
    {
        var f = g * (e.E(0) - e.E(1));
        e.Flow(0, f); e.Flow(1, -f);
    }
}

/// <summary>
/// Speicher zwischen zwei Anschlüssen. parallel (Kondensator): Zustand v, f = C·dv/dt. Sonst (Spule, Feder): Zustand ist
/// der Fluss bzw. die Auslenkung; Spule L·di/dt = v, Feder dx/dt = v und f = k·x
/// </summary>
internal sealed class Storage(Domain d, string name, double fallback, string initName, bool parallel, bool spring = false) : PhysComponent
{
    private double k, x0;
    public override Domain[] Left => [d];
    public override Domain[] Right => [d];
    public override int Internal => 1;
    public override double[] Initial => [x0];
    public override void Setup(Resolved r) { k = Positive(r, name, fallback, zero: spring); x0 = P(r, initName, 0); }
    public override void Eval(PhysEval e)
    {
        var v = e.E(0) - e.E(1);
        double f;
        if (parallel) { e.Eq(0, e.Z(0) - v); f = k * e.Dz(0); }
        else if (spring) { e.Eq(0, e.Dz(0) - v); f = k * e.Z(0); }
        else { e.Eq(0, k * e.Dz(0) - v); f = e.Z(0); }
        e.Flow(0, f); e.Flow(1, -f);
    }
}

/// <summary>Masse, Trägheit: ein Anschluss gegen die Referenz, f = m·dv/dt</summary>
internal sealed class Mass(Domain d, string name, double fallback, string initName) : PhysComponent
{
    private double m, v0;
    public override Domain[] Left => [d];
    public override int Internal => 1;
    public override double[] Initial => [v0];
    public override void Setup(Resolved r) { m = Positive(r, name, fallback); v0 = P(r, initName, 0); }
    public override void Eval(PhysEval e)
    {
        e.Eq(0, e.Z(0) - e.E(0));
        e.Flow(0, m * e.Dz(0));
    }
}

/// <summary>Quelle der Potentialgröße (Spannung, Drehzahl, Geschwindigkeit): E(rechts) − E(links) = Wert</summary>
internal sealed class EffortSource(Domain d, string name, bool controlled, double fallback = 1) : PhysComponent
{
    private double value;
    public override int SignalIn => controlled ? 1 : 0;
    public override Domain[] Left => [d];
    public override Domain[] Right => [d];
    public override int Internal => 1;
    public override void Setup(Resolved r) { if (!controlled) value = P(r, name, fallback); }
    public override void Eval(PhysEval e)
    {
        var w = controlled ? e.Input(0) : value;
        e.Eq(0, e.E(1) - e.E(0) - w);
        e.Flow(0, e.Z(0)); e.Flow(1, -e.Z(0));
    }
}

/// <summary>Quelle der Flussgröße (Strom, Moment, Kraft): geht links hinein und rechts ins Netz hinaus</summary>
internal sealed class FlowSource(Domain d, string name, bool controlled, double fallback = 1) : PhysComponent
{
    private double value;
    public override int SignalIn => controlled ? 1 : 0;
    public override Domain[] Left => [d];
    public override Domain[] Right => [d];
    public override void Setup(Resolved r) { if (!controlled) value = P(r, name, fallback); }
    public override void Eval(PhysEval e)
    {
        var f = controlled ? e.Input(0) : value;
        e.Flow(0, f); e.Flow(1, -f);
    }
}

/// <summary>Sensor der Potentialgröße E(rechts) − E(links); mechanisch dazu der Weg bzw. Winkel als zweiter Ausgang</summary>
internal sealed class EffortSensor(Domain d, bool integrate) : PhysComponent
{
    private double x0;
    public override int SignalOut => integrate ? 2 : 1;
    public override Domain[] Left => [d];
    public override Domain[] Right => [d];
    public override int Internal => integrate ? 1 : 0;
    public override double[] Initial => integrate ? [x0] : [];
    public override void Setup(Resolved r) { if (integrate) x0 = P(r, d == Domain.Rotational ? "phi0" : "x0", 0); }
    public override void Eval(PhysEval e)
    {
        var v = e.E(1) - e.E(0);
        e.Output(0, v);
        if (integrate) { e.Eq(0, e.Dz(0) - v); e.Output(1, e.Z(0)); }
    }
}

/// <summary>Sensor der Flussgröße (in Reihe): f von links nach rechts, kein Potentialunterschied</summary>
internal sealed class FlowSensor(Domain d) : PhysComponent
{
    public override int SignalOut => 1;
    public override Domain[] Left => [d];
    public override Domain[] Right => [d];
    public override int Internal => 1;
    public override void Eval(PhysEval e)
    {
        e.Eq(0, e.E(0) - e.E(1));
        e.Flow(0, e.Z(0)); e.Flow(1, -e.Z(0));
        e.Output(0, e.Z(0));
    }
}

/// <summary>Diode, stückweise linear wie in Simscape: unter Vf Leitwert Goff, darüber Widerstand Ron</summary>
internal sealed class Diode : PhysComponent
{
    private double vf, ron, goff;
    public override Domain[] Left => [Domain.Electrical];
    public override Domain[] Right => [Domain.Electrical];
    public override void Setup(Resolved r) { vf = P(r, "Vf", 0.6); ron = Positive(r, "Ron", 0.3); goff = Positive(r, "Goff", 1e-8, zero: true); }
    public override void Eval(PhysEval e)
    {
        var v = e.E(0) - e.E(1);
        var i = v <= vf ? v * goff : vf * goff + (v - vf) / ron;
        e.Flow(0, i); e.Flow(1, -i);
    }
}

/// <summary>Schalter, gesteuert: geschlossen (Ron), solange das Signal über der Schwelle liegt, sonst offen (Goff)</summary>
internal sealed class ElectricalSwitch : PhysComponent
{
    private double ron, goff, threshold;
    public override int SignalIn => 1;
    public override Domain[] Left => [Domain.Electrical];
    public override Domain[] Right => [Domain.Electrical];
    public override void Setup(Resolved r) { ron = Positive(r, "Ron", 0.01); goff = Positive(r, "Goff", 1e-8, zero: true); threshold = P(r, "Schwelle", 0.5); }
    public override void Eval(PhysEval e)
    {
        var g = e.Input(0) > threshold ? 1 / ron : goff;
        var i = g * (e.E(0) - e.E(1));
        e.Flow(0, i); e.Flow(1, -i);
    }
}

/// <summary>Reibung: Coulomb (geglättet mit tanh über der Schwellgeschwindigkeit) plus viskos</summary>
internal sealed class Friction(Domain d) : PhysComponent
{
    private double coulomb, viscous, vth;
    public override Domain[] Left => [d];
    public override Domain[] Right => [d];
    public override void Setup(Resolved r)
    {
        coulomb = Positive(r, "Coulomb", d == Domain.Rotational ? 0.1 : 10, zero: true);
        viscous = Positive(r, "Viskos", 0, zero: true);
        vth = Positive(r, "Schwelle", 1e-3);
    }
    public override void Eval(PhysEval e)
    {
        var v = e.E(0) - e.E(1);
        var f = coulomb * Math.Tanh(v / vth) + viscous * v;
        e.Flow(0, f); e.Flow(1, -f);
    }
}

/// <summary>Ideales Getriebe: ω_links = n·ω_rechts, Moment rechts = n·Moment links (gegen die Referenz)</summary>
internal sealed class Gear : PhysComponent
{
    private double ratio;
    public override Domain[] Left => [Domain.Rotational];
    public override Domain[] Right => [Domain.Rotational];
    public override int Internal => 1;
    public override void Setup(Resolved r)
    {
        ratio = P(r, "Uebersetzung", 2);
        if (ratio == 0 || !double.IsFinite(ratio)) throw new Exception("Uebersetzung darf nicht 0 sein");
    }
    public override void Eval(PhysEval e)
    {
        e.Eq(0, e.E(0) - ratio * e.E(1));
        e.Flow(0, e.Z(0)); e.Flow(1, -ratio * e.Z(0));
    }
}

/// <summary>Rad an Achse (Zahnstange): v = r·ω, Moment = r·Kraft</summary>
internal sealed class WheelAxle : PhysComponent
{
    private double radius;
    public override Domain[] Left => [Domain.Rotational];
    public override Domain[] Right => [Domain.Translational];
    public override int Internal => 1;
    public override void Setup(Resolved r) { radius = Positive(r, "Radius", 0.3); }
    public override void Eval(PhysEval e)
    {
        e.Eq(0, e.E(1) - radius * e.E(0));
        e.Flow(0, radius * e.Z(0)); e.Flow(1, -e.Z(0));
    }
}

/// <summary>
/// Gleichstrommotor: elektrisch + und − links, Welle und Gehäuse rechts. Ankerkreis L·di/dt + R·i + k·ω = u, Moment k·i;
/// Läufer mit Trägheit J und Dämpfung b
/// </summary>
internal sealed class DcMotor : PhysComponent
{
    private double res, ind, k, j, b, i0, w0;
    public override Domain[] Left => [Domain.Electrical, Domain.Electrical];
    public override Domain[] Right => [Domain.Rotational, Domain.Rotational];
    public override int Internal => 2;
    public override double[] Initial => [i0, w0];
    public override void Setup(Resolved r)
    {
        res = Positive(r, "R", 1); ind = Positive(r, "L", 1e-3, zero: true); k = Positive(r, "k", 0.05);
        j = Positive(r, "J", 1e-5, zero: true); b = Positive(r, "b", 1e-6, zero: true);
        i0 = P(r, "i0", 0); w0 = P(r, "w0", 0);
    }
    public override void Eval(PhysEval e)
    {
        var u = e.E(0) - e.E(1);
        var w = e.E(2) - e.E(3);
        var i = e.Z(0);
        e.Eq(0, ind * e.Dz(0) + res * i + k * w - u);
        e.Eq(1, e.Z(1) - w);
        e.Flow(0, i); e.Flow(1, -i);
        // Moment an die Welle: k·i abzüglich Läuferträgheit und Dämpfung
        var tau = k * i - j * e.Dz(1) - b * w;
        e.Flow(2, -tau); e.Flow(3, tau);
    }
}
