// Eingebaute Blöcke beim Rechnen. Parameternamen, Vorgabewerte, Hilfetexte und Symbole stehen in
// web/src/engine/library.ts (der Editor braucht sie); hier steht nur, wie die Blöcke rechnen.
// Der Browser schickt jeden Parameter mit, auch die Vorgabewerte (resolve() in web/src/engine/block.ts).
namespace MatPerfekt.Simulation;

public static class Library
{
    private static readonly Dictionary<string, Func<SimBlock>> Types = new()
    {
        ["Sine"] = () => new Sine(), ["Step"] = () => new StepBlock(), ["Ramp"] = () => new Ramp(), ["Pulse"] = () => new Pulse(),
        ["Constant"] = () => new Constant(), ["Clock"] = () => new Clock(), ["Noise"] = () => new Noise(),
        ["Gain"] = () => new Gain(), ["Sum"] = () => new Sum(), ["SumRound"] = () => new SumRound(), ["Product"] = () => new Product(), ["Abs"] = () => new AbsBlock(), ["MathFcn"] = () => new MathFcn(),
        ["Sqrt"] = () => new SqrtBlock(), ["Switch"] = () => new Switch(), ["Comparator"] = () => new Comparator(),
        ["Saturation"] = () => new Saturation(), ["DeadZone"] = () => new DeadZone(), ["Relay"] = () => new Relay(),
        ["ThreePoint"] = () => new ThreePoint(), ["Preload"] = () => new Preload(), ["RateLimiter"] = () => new RateLimiter(),
        ["ActuatorRate"] = () => new ActuatorRate(), ["ActuatorMotor"] = () => new ActuatorMotor(),
        ["Integrator"] = () => new Integrator(), ["IntegratorLimited"] = () => new IntegratorLimited(), ["PT1"] = () => new Pt1(),
        ["PT1T2"] = () => new Pt1T2(), ["PT2"] = () => new Pt2(), ["DT1"] = () => new Dt1(), ["TransferFcn"] = () => new TransferFcn(),
        ["PID"] = () => new Pid(false), ["PIDT1"] = () => new Pid(true), ["TransportDelay"] = () => new TransportDelay(), ["PTn"] = () => new Ptn(),
        ["UnitDelay"] = () => new UnitDelay(), ["ZOH"] = () => new Zoh(), ["RateTransition"] = () => new Zoh(), ["DiscreteIntegrator"] = () => new DiscreteIntegrator(), ["DiscretePID"] = () => new DiscretePid(),
        ["Lookup"] = () => new LookupBlock(), ["AdcSampling"] = () => new AdcSampling(),
        ["Scope"] = () => new Scope(), ["XYGraph"] = () => new Scope(2), ["Display"] = () => new Recorder(), ["Bargraph"] = () => new Recorder(), ["Lamp"] = () => new Recorder(),
        ["Spectrum"] = () => new Recorder(), ["ToWorkspace"] = () => new Recorder(), ["FromWorkspace"] = () => new FromWorkspace(),
        ["VariableValue"] = () => new VariableValue(), ["Toggle"] = () => new Toggle(),
        ["Mux"] = () => new Mux(), ["Demux"] = () => new Demux(),
        ["Submodel"] = () => new Submodel(), ["SubIn"] = () => new PassThrough(), ["SubOut"] = () => new PassThrough(),
        ["DigitalIn"] = () => new DigitalIn(), ["DigitalOut"] = () => new Recorder(), ["AnalogIn"] = () => new AnalogIn(), ["EncoderIn"] = () => new EncoderIn(), ["PulseIn"] = () => new PulseIn(), ["PwmOut"] = () => new Recorder(), ["Servo"] = () => new Recorder(), ["RgbLed"] = () => new RgbLed(), ["I2cSensor"] = () => new SensorBlock(), ["Ds18b20"] = () => new SensorBlock(), ["PowerMeter"] = () => new PowerMeterBlock(), ["CharacteristicSweep"] = () => new CharacteristicSweep(),
        // Factory in a Box: Nummer des Sensors und Zahl seiner Werte wie FIAB_SENSORS in web/src/engine/fiab.ts (Test: fiab.test.ts)
        ["FiabLichtschranke1"] = () => new FiabInput(0, 1), ["FiabLichtschranke2"] = () => new FiabInput(1, 1), ["FiabEingang1"] = () => new FiabInput(2, 1), ["FiabEingang2"] = () => new FiabInput(3, 1),
        ["FiabDruck"] = () => new FiabInput(4, 1), ["FiabWaage"] = () => new FiabInput(5, 2), ["FiabStepper1Ist"] = () => new FiabInput(6, 5), ["FiabStepper2Ist"] = () => new FiabInput(7, 5),
        ["FiabVersorgung"] = () => new FiabInput(8, 3), ["FiabTemperatur"] = () => new FiabInput(9, 1), ["FiabBlock"] = () => new FiabInput(10, 2), ["FiabRoArmIst"] = () => new FiabInput(11, 3),
        ["FiabRoArmGelenke"] = () => new FiabInput(12, 6), ["FiabMalibottiIst"] = () => new FiabInput(13, 4), ["FiabFuBandIst"] = () => new FiabInput(14, 6), ["FiabFuKompressorIst"] = () => new FiabInput(15, 6),
        ["FiabWaegetransmitter"] = () => new FiabInput(16, 3), ["FiabIoLink"] = () => new FiabInput(17, 4),
        ["FiabVentil1"] = () => new Recorder(), ["FiabVentil2"] = () => new Recorder(), ["FiabVentil3"] = () => new Recorder(), ["FiabVakuumventil"] = () => new Recorder(), ["FiabVakuumpumpe"] = () => new Recorder(),
        ["FiabBand"] = () => new Recorder(), ["FiabKompressor"] = () => new Recorder(), ["FiabStepperFreigabe"] = () => new Recorder(), ["FiabStepper1Ziel"] = () => new Recorder(), ["FiabStepper2Ziel"] = () => new Recorder(),
        ["FiabStepper1Referenz"] = () => new Recorder(), ["FiabStepper2Referenz"] = () => new Recorder(), ["FiabLichtstreifen"] = () => new Recorder(), ["FiabEinzelLed"] = () => new Recorder(),
        ["FiabRoArm"] = () => new Recorder(), ["FiabMalibotti"] = () => new Recorder(), ["FiabFuBand"] = () => new FiabDrive(), ["FiabFuKompressor"] = () => new FiabDrive(),
        ["TriggerStart"] = () => new TriggerStart(), ["TriggerStop"] = () => new TriggerStop(), ["StopSimulation"] = () => new StopSimulation(),
        ["RepeatingSequence"] = () => new RepeatingSequence(), ["SignalEditor"] = () => new SignalEditor(), ["PwmGenerator"] = () => new PwmGenerator(), ["MinMax"] = () => new MinMax(), ["Divide"] = () => new Divide(),
        ["RelationalOperator"] = () => new Relational(false), ["CompareToConstant"] = () => new Relational(true), ["LogicalOperator"] = () => new Logical(),
        ["Quantizer"] = () => new Quantizer(), ["Backlash"] = () => new Backlash(), ["ManualSwitch"] = () => new ManualSwitch(), ["MultiportSwitch"] = () => new MultiportSwitch(),
        ["Derivative"] = () => new Derivative(), ["Terminator"] = () => new Terminator(),
        ["ZeroPole"] = () => new ZeroPole(), ["StateSpace"] = () => new StateSpace(), ["DiscreteTransferFcn"] = () => new DiscreteTransferFcn(), ["DiscreteStateSpace"] = () => new DiscreteStateSpace(), ["RecursiveArx"] = () => new RecursiveArxBlock(), ["KalmanFilter"] = () => new KalmanFilterBlock(), ["Mpc"] = () => new MpcBlock(), ["CsFunction"] = () => new FunctionBlock(), ["Luenberger"] = () => new LuenbergerObserver(),
        ["LeadLag"] = () => new LeadLag(), ["Allpass"] = () => new Allpass(), ["AsymPT1"] = () => new AsymPt1(), ["IndustrialPID"] = () => new IndustrialPid(),
        ["RSFlipFlop"] = () => new RsFlipFlop(), ["DFlipFlop"] = () => new DFlipFlop(), ["JKFlipFlop"] = () => new JkFlipFlop(), ["Monoflop"] = () => new Monoflop(),
        ["TON"] = () => new IecTimer(IecTimer.Kind.On), ["TOF"] = () => new IecTimer(IecTimer.Kind.Off), ["TP"] = () => new IecTimer(IecTimer.Kind.Pulse), ["EdgeDetect"] = () => new EdgeDetect(),
        ["CTU"] = () => new IecCounter(IecCounter.Kind.Up), ["CTD"] = () => new IecCounter(IecCounter.Kind.Down), ["CTUD"] = () => new IecCounter(IecCounter.Kind.UpDown),
        ["Counter"] = () => new Counter(), ["TruthTable"] = () => new TruthTable(), ["SampleHold"] = () => new SampleHold(), ["Statistics"] = () => new Statistics(), ["Extremum"] = () => new Extremum(),
        ["StateChart"] = () => new StateChartBlock(), ["FuzzyLogic"] = () => new FuzzyBlock(), ["CanReceive"] = () => new CanReceive(), ["CanSend"] = () => new CanSend(),
        ["CanopenPdoReceive"] = () => new CanopenPdoReceive(), ["CanopenPdoSend"] = () => new CanopenPdoSend(), ["CanopenSdoRead"] = () => new CanopenSdoRead(), ["ObdPidRead"] = () => new ObdPidRead(),
    };

    public static IEnumerable<string> Names => Types.Keys;

    /// <summary>Eingebauter Block; sonst fragt custom (eigene C#-Blöcke, "cs:…").</summary>
    /// <summary>Physikalische Blocktypen mit ihrer Zahl an Signaleingängen (dahinter liegen die Anschlüsse)</summary>
    public static IReadOnlyDictionary<string, int> PhysicalSignalInputs() =>
        PhysicalLibrary.Types.Select(kv => (kv.Key, kv.Value().SignalIn)).Concat(MultibodyParts.Ports.Select(kv => (kv.Key, kv.Value.In))).ToDictionary(x => x.Key, x => x.Item2);
    /// <summary>Was Model.Connect im Skript als Anschluss ansieht (Shared/PhysicalPorts.cs)</summary>
    public static IReadOnlyDictionary<string, int> PhysicalSignalInputsOfScript() => MatPerfekt.Numerics.PhysicalPorts.SignalInputs;

    public static Func<string, SimBlock?> Resolver(Func<string, SimBlock?>? custom = null) =>
        type => Types.TryGetValue(type, out var f) ? f() : custom?.Invoke(type);
}

/// <summary>Hilfen mit der Semantik von JavaScript, damit die Ergebnisse zu den Tests und zur Firmware passen.</summary>
internal static class Js
{
    public static double Clamp(double v, double lo, double hi) => Math.Min(hi, Math.Max(lo, v));
    public static double Sign(double v) => double.IsNaN(v) ? double.NaN : v > 0 ? 1 : v < 0 ? -1 : v;
    public static bool IsInteger(double v) => double.IsFinite(v) && Math.Floor(v) == v;
    /// <summary>x | 0</summary>
    public static int ToInt32(double v)
    {
        if (!double.IsFinite(v)) return 0;
        var t = Math.Truncate(v) % 4294967296.0;
        if (t < 0) t += 4294967296.0;
        return unchecked((int)(uint)t);
    }

    /// <summary>true, wenn t ein Abtastzeitpunkt k·Ts ist (mit Toleranz für Gleitkomma).</summary>
    public static bool Hit(double t, double ts)
    {
        if (!(ts > 0)) return true;
        var k = Simulator.JsRound(t / ts);
        return Math.Abs(t - k * ts) <= 1e-9 * Math.Max(1, Math.Abs(t));
    }
}

// ---- Quellen ----------------------------------------------------------------------------------------
internal abstract class Source : SimBlock
{
    public override int Inputs(Resolved r) => 0;
    public override bool Feedthrough(Resolved r) => false;
}
internal sealed class Sine : Source
{
    private double a, f, ph, off;
    public override void Bind(Resolved r) { a = r["Amplitude"]; f = r["Frequenz_Hz"]; ph = r["Phase_rad"]; off = r["Offset"]; }
    public override void Output(Ctx c) => c.Y[0] = off + a * Math.Sin(2 * Math.PI * f * c.T + ph);
}
internal sealed class StepBlock : Source
{
    private double zeit, end, start;
    public override void Bind(Resolved r) { zeit = r["Zeit"]; end = r["Endwert"]; start = r["Anfangswert"]; }
    public override void Output(Ctx c) => c.Y[0] = c.T >= zeit - 1e-12 ? end : start;
    public override double NextBreak(Resolved r, double t) => r["Zeit"] > t + 1e-12 ? r["Zeit"] : double.PositiveInfinity;
}
internal sealed class Ramp : Source
{
    public override void Output(Ctx c) => c.Y[0] = c.P("Anfangswert") + (c.T > c.P("Startzeit") ? c.P("Steigung") * (c.T - c.P("Startzeit")) : 0);
    public override double NextBreak(Resolved r, double t) => r["Startzeit"] > t + 1e-12 ? r["Startzeit"] : double.PositiveInfinity;
}
internal sealed class Pulse : Source
{
    public override void Output(Ctx c)
    {
        double t = c.T - c.P("Verzoegerung"), p = c.P("Periode");
        var ph = t - p * Math.Floor(t / p + 1e-12);
        c.Y[0] = t >= -1e-12 && ph < p * c.P("Breite_Prozent") / 100 - 1e-12 ? c.P("Amplitude") : 0;
    }
    public override double NextBreak(Resolved r, double t)
    {
        double d = r["Verzoegerung"], p = r["Periode"], on = p * r["Breite_Prozent"] / 100, eps = 1e-12 * Math.Max(1, Math.Abs(t));
        if (!(p > 0)) return double.PositiveInfinity;
        if (t < d - eps) return d;
        var k = Math.Floor((t - d) / p + 1e-12);
        foreach (var b in new[] { d + k * p + on, d + (k + 1) * p, d + (k + 1) * p + on })
            if (b > t + eps) return b;
        return double.PositiveInfinity;
    }
}
internal sealed class Constant : Source
{
    private double w;
    public override void Bind(Resolved r) => w = r["Wert"];
    public override void Output(Ctx c) => c.Y[0] = w;
}
internal sealed class Clock : Source { public override void Output(Ctx c) => c.Y[0] = c.T; }
internal sealed class Noise : Source
{
    private int seed;
    private double val;
    /// <summary>Box-Muller mit eigenem, reproduzierbarem Zufallsgenerator (mulberry32)</summary>
    private double Gaussian()
    {
        double Rnd()
        {
            var t = seed = unchecked(seed + 0x6d2b79f5);
            t = unchecked((t ^ (t >>> 15)) * (t | 1));
            t ^= unchecked(t + (t ^ (t >>> 7)) * (t | 61));
            return (uint)(t ^ (t >>> 14)) / 4294967296.0;
        }
        double u1 = Math.Max(Rnd(), 1e-12), u2 = Rnd();
        return Math.Sqrt(-2 * Math.Log(u1)) * Math.Cos(2 * Math.PI * u2);
    }
    public override void Init(Ctx c) { seed = Js.ToInt32(c.P("Startwert_Zufall")); val = Gaussian(); }
    public override void Output(Ctx c) => c.Y[0] = c.P("Mittelwert") + c.P("Standardabweichung") * val;
    public override void Update(Ctx c) { if (Js.Hit(c.T + c.H, c.P("Abtastzeit"))) val = Gaussian(); }
}
internal sealed class VariableValue : Source
{
    public override void Output(Ctx c) => c.Y[0] = Js.Clamp(c.P("Startwert"), c.P("Min"), c.P("Max"));
}
/// <summary>Schalter: Ein oder Aus je nach Stellung (Startwert 0/1, im Lauf vom Browser verstellt)</summary>
internal sealed class Toggle : Source
{
    public override void Output(Ctx c) => c.Y[0] = c.P("Startwert") != 0 ? c.P("Ein") : c.P("Aus");
}
internal sealed class FromWorkspace : Source
{
    private double[] daten = [];
    public override void Init(Ctx c)
    {
        var d = daten = c.V("Daten");
        if (d.Length % 2 != 0) throw new Exception("Daten: Zeitreihe oder Matrix mit zwei Spalten [t y] erwartet");
        for (var i = 2; i < d.Length; i += 2) if (!(d[i] > d[i - 2])) throw new Exception("Daten: die Zeiten müssen aufsteigen");
    }
    public override void Output(Ctx c)
    {
        // linear interpoliert, außerhalb bleibt der erste oder letzte Wert stehen
        var d = daten;
        int n = d.Length / 2, lo = 0, hi = n - 1;
        if (n == 0) { c.Y[0] = double.NaN; return; }
        if (c.T <= d[0]) { c.Y[0] = d[1]; return; }
        if (c.T >= d[2 * hi]) { c.Y[0] = d[2 * hi + 1]; return; }
        while (hi - lo > 1) { var m = (lo + hi) >> 1; if (d[2 * m] <= c.T) lo = m; else hi = m; }
        c.Y[0] = d[2 * lo + 1] + (d[2 * hi + 1] - d[2 * lo + 1]) * (c.T - d[2 * lo]) / (d[2 * hi] - d[2 * lo]);
    }
}

// ---- Mathematik ---------------------------------------------------------------------------------------
internal sealed class Gain : SimBlock
{
    private double k;
    public override void Bind(Resolved r) => k = r["K"];
    public override void Output(Ctx c) => c.Y[0] = k * c.U[0];
}
internal sealed class Sum : SimBlock
{
    private double sign, sign3;
    /// <summary>Vorzeichen3 ≠ 0: dritter Eingang (fehlt in älteren Modellen: zwei Eingänge)</summary>
    private static double Third(Resolved r) => r["Vorzeichen3"] is var s && !double.IsNaN(s) ? s : 0;
    public override int Inputs(Resolved r) => Third(r) != 0 ? 3 : 2;
    public override void Bind(Resolved r) { sign = r["Vorzeichen2"]; sign3 = Third(r); }
    public override void Output(Ctx c) => c.Y[0] = c.U[0] + sign * c.U[1] + (sign3 != 0 ? sign3 * c.U[2] : 0);
}
/// <summary>Runder Summierer (web/src/engine/sum-round.ts): Vorzeichen aus der Operatorenfolge „+ -“, die Lage der Eingänge zählt nur fürs Bild</summary>
internal sealed class SumRound : SimBlock
{
    private double[] signs = [];
    internal static double[] Signs(Resolved r)
    {
        var text = r.S.TryGetValue("Operatoren", out var t) ? t : "+ -";
        var list = new List<double>();
        foreach (var ch in text)
        {
            if (char.IsWhiteSpace(ch)) continue;
            list.Add(ch switch { '+' => 1, '-' or '−' => -1, _ => throw new ArgumentException($"Operator „{ch}“ gibt es nicht: nur + und -") });
        }
        if (list.Count == 0) throw new ArgumentException("Operatoren fehlen: z. B. „+ -“");
        return [.. list];
    }
    public override int Inputs(Resolved r) => Signs(r).Length;
    public override void Bind(Resolved r) => signs = Signs(r);
    public override void Output(Ctx c)
    {
        double y = 0;
        for (int i = 0; i < signs.Length; i++) y += signs[i] * c.U[i];
        c.Y[0] = y;
    }
}
internal sealed class Product : SimBlock
{
    public override int Inputs(Resolved r) => 2;
    public override void Output(Ctx c) => c.Y[0] = c.U[0] * c.U[1];
}
internal sealed class Comparator : SimBlock
{
    public override int Inputs(Resolved r) => 2;
    public override void Output(Ctx c) => c.Y[0] = c.U[0] - c.U[1];
}
internal sealed class AbsBlock : SimBlock { public override void Output(Ctx c) => c.Y[0] = Math.Abs(c.U[0]); }
/// <summary>Mathematische Funktion des Eingangs; die Nummer ist die Option "Funktion" in library.ts (wie mathfcn_out in mp_model.c).</summary>
internal sealed class MathFcn : SimBlock
{
    private int f;
    public override void Bind(Resolved r) => f = (int)r["Funktion"];
    public override void Output(Ctx c)
    {
        double u = c.U[0];
        c.Y[0] = f switch
        {
            0 => Math.Sin(u), 1 => Math.Cos(u), 2 => Math.Tan(u), 3 => Math.Asin(u), 4 => Math.Acos(u), 5 => Math.Atan(u),
            6 => Math.Exp(u), 7 => Math.Log(u), 8 => Math.Log10(u), 9 => u * u, 10 => 1 / u, 11 => Js.Sign(u),
            12 => Math.Floor(u), 13 => Math.Ceiling(u), 14 => Math.Round(u, MidpointRounding.AwayFromZero),
            _ => throw new Exception($"Funktion {f} gibt es nicht"),
        };
    }
}
internal sealed class SqrtBlock : SimBlock { public override void Output(Ctx c) => c.Y[0] = Js.Sign(c.U[0]) * Math.Sqrt(Math.Abs(c.U[0])); }
internal sealed class Switch : SimBlock
{
    private bool upper;
    public override int Inputs(Resolved r) => 3;
    public override int ZeroCrossings(Resolved r) => 1;
    public override void ZcSignals(Ctx c, Span<double> z) => z[0] = c.U[1] - c.P("Schwelle");
    public override void Output(Ctx c)
    {
        // Mit Nulldurchgängen (ode45) bleibt die Stellung in Zwischenstufen, umgeschaltet wird beim Ereignis
        if (c.ModeUpdate) upper = c.U[1] >= c.P("Schwelle");
        c.Y[0] = upper ? c.U[0] : c.U[2];
    }
}

// ---- Unstetigkeiten ---------------------------------------------------------------------------------------
internal sealed class Saturation : SimBlock
{
    private double min, max;
    /// <summary>−1: unten begrenzt, 0: linear, 1: oben begrenzt</summary>
    private int mode;
    public override void Bind(Resolved r) { min = r["Min"]; max = r["Max"]; }
    public override int ZeroCrossings(Resolved r) => 2;
    public override void ZcSignals(Ctx c, Span<double> z) { z[0] = c.U[0] - max; z[1] = c.U[0] - min; }
    public override void Output(Ctx c)
    {
        var u = c.U[0];
        if (!c.HoldModes) { c.Y[0] = Js.Clamp(u, min, max); return; }
        if (c.ModeUpdate) mode = u >= max ? 1 : u <= min ? -1 : 0;
        // In Zwischenstufen gilt der Modus weiter (auch linear über die Grenze hinaus), bis ode45 den Durchgang ortet
        c.Y[0] = mode > 0 ? max : mode < 0 ? min : u;
    }
}
internal sealed class DeadZone : SimBlock
{
    public override void Output(Ctx c)
    {
        var u = c.U[0];
        c.Y[0] = u > c.P("Ende") ? u - c.P("Ende") : u < c.P("Start") ? u - c.P("Start") : 0;
    }
}
internal sealed class Relay : SimBlock
{
    private bool on;
    public override void Init(Ctx c) => on = false;
    public override void Output(Ctx c)
    {
        // Nur in Hauptschritten schalten: sonst bleibt der Solver an der Schwelle hängen
        // ode45 mit Nulldurchgängen schaltet zusätzlich genau am Durchgang (Ereignis)
        if (c.Major || c.Event) { if (c.U[0] >= c.P("Ein_ab")) on = true; else if (c.U[0] <= c.P("Aus_ab")) on = false; }
        c.Y[0] = on ? c.P("Wert_Ein") : c.P("Wert_Aus");
    }
    public override int ZeroCrossings(Resolved r) => 1;
    public override void ZcSignals(Ctx c, Span<double> z) => z[0] = on ? c.U[0] - c.P("Aus_ab") : c.U[0] - c.P("Ein_ab");
}
internal sealed class ThreePoint : SimBlock
{
    private double z;
    public override void Init(Ctx c) => z = 0;
    public override void Output(Ctx c)
    {
        if (c.Major || c.Event)
        {
            double u = c.U[0], a = c.P("Ansprechwert"), off = a - c.P("Hysterese");
            z = u >= a ? 1 : u <= -a ? -1 : z == 1 && u < off ? 0 : z == -1 && u > -off ? 0 : z;
        }
        c.Y[0] = z * c.P("Wert");
    }
    public override int ZeroCrossings(Resolved r) => 2;
    public override void ZcSignals(Ctx c, Span<double> s)
    {
        double u = c.U[0], a = c.P("Ansprechwert"), off = a - c.P("Hysterese");
        // je Zustand die Schwellen, an denen er wechselt
        if (z == 0) { s[0] = u - a; s[1] = -a - u; }
        else if (z == 1) { s[0] = off - u; s[1] = -1; }
        else { s[0] = u + off; s[1] = -1; }
    }
}
internal sealed class Preload : SimBlock
{
    public override void Output(Ctx c) { var u = c.U[0]; c.Y[0] = u + c.P("Vorlast") * Js.Sign(u); }
}
internal sealed class RateLimiter : SimBlock
{
    private double? prev;
    private double tPrev;
    public override void Init(Ctx c) { prev = null; tPrev = 0; }
    public override void Output(Ctx c)
    {
        var u = c.U[0];
        if (prev is not double p) { c.Y[0] = u; return; }
        var dt = c.T - tPrev;
        c.Y[0] = Math.Min(p + c.P("Steigend") * dt, Math.Max(p + c.P("Fallend") * dt, u));
    }
    public override void Update(Ctx c) { prev = c.Y[0]; tPrev = c.T; }
}
internal static class Stellbereich
{
    public static void Check(Ctx c)
    {
        if (!(c.P("Max") > c.P("Min"))) throw new Exception("Min muss kleiner als Max sein");
        if (!(c.P("Stellzeit") > 0)) throw new Exception("Stellzeit muss größer als 0 sein");
        if (!(c.P("Startwert") >= c.P("Min") && c.P("Startwert") <= c.P("Max"))) throw new Exception("Startwert muss zwischen Min und Max liegen");
    }
}
internal sealed class ActuatorRate : SimBlock
{
    private double prev, tPrev;
    public override void Init(Ctx c) { Stellbereich.Check(c); prev = c.P("Startwert"); tPrev = 0; }
    public override void Output(Ctx c)
    {
        // Folgt dem (begrenzten) Eingang höchstens mit (Max − Min)/Stellzeit, wie der Steigungsbegrenzer
        double v = (c.P("Max") - c.P("Min")) / c.P("Stellzeit"), dt = c.T - tPrev, u = Js.Clamp(c.U[0], c.P("Min"), c.P("Max"));
        c.Y[0] = Math.Min(prev + v * dt, Math.Max(prev - v * dt, u));
    }
    public override void Update(Ctx c) { prev = c.Y[0]; tPrev = c.T; }
}
internal sealed class ActuatorMotor : SimBlock
{
    public override int States(Resolved r) => 1;
    public override bool Feedthrough(Resolved r) => false;
    public override void Init(Ctx c) { Stellbereich.Check(c); c.X[0] = c.P("Startwert"); }
    public override void Output(Ctx c)
    {
        if (c.Major) c.X[0] = Js.Clamp(c.X[0], c.P("Min"), c.P("Max"));
        c.Y[0] = Js.Clamp(c.X[0], c.P("Min"), c.P("Max"));
    }
    // Eingang −1 … +1 (z. B. vom Dreipunktglied): fährt mit konstanter Geschwindigkeit, hält an den Anschlägen
    public override void Derivative(Ctx c)
    {
        double x = c.X[0], r = (c.P("Max") - c.P("Min")) / c.P("Stellzeit") * Js.Clamp(c.U[0], -1, 1);
        c.Dx[0] = (x >= c.P("Max") && r > 0) || (x <= c.P("Min") && r < 0) ? 0 : r;
    }
}

// ---- Kontinuierlich -------------------------------------------------------------------------------------
internal abstract class Continuous : SimBlock
{
    public override int States(Resolved r) => 1;
    public override bool Feedthrough(Resolved r) => false;
}
/// <summary>Integrator, optional mit Reset am zweiten Eingang (1 steigend, 2 fallend, 3 beide Flanken, 4 Pegel ≠ 0) wie in Simulink</summary>
internal sealed class Integrator : Continuous
{
    private double prev;
    private bool started, hold;
    public override int Inputs(Resolved r) => r["Reset"] > 0 ? 2 : 1;
    public override void Init(Ctx c) { c.X[0] = c.P("Startwert"); started = hold = false; }
    public override void Output(Ctx c)
    {
        var mode = c.P("Reset");
        if (c.Major && mode > 0)
        {
            double r = c.U[1];
            bool up = started && prev <= 0 && r > 0, down = started && prev > 0 && r <= 0;
            hold = mode == 4 && r != 0;
            if (hold || (mode == 1 && up) || (mode == 2 && down) || (mode == 3 && (up || down))) c.X[0] = c.P("Startwert");
            prev = r; started = true;
        }
        c.Y[0] = c.xs[c.xOff];
    }
    public override void Derivative(Ctx c) => c.dxs[c.xOff] = hold ? 0 : c.U[0];
}
internal sealed class IntegratorLimited : Continuous
{
    public override void Init(Ctx c)
    {
        if (!(c.P("Max") > c.P("Min"))) throw new Exception("Min muss kleiner als Max sein");
        c.X[0] = Js.Clamp(c.P("Startwert"), c.P("Min"), c.P("Max"));
    }
    public override void Output(Ctx c)
    {
        if (c.Major) c.X[0] = Js.Clamp(c.X[0], c.P("Min"), c.P("Max"));
        c.Y[0] = Js.Clamp(c.X[0], c.P("Min"), c.P("Max"));
    }
    // An der Grenze hält der Integrator an, solange der Eingang weiter hinaus will
    public override void Derivative(Ctx c)
    {
        double x = c.X[0], u = c.U[0];
        c.Dx[0] = (x >= c.P("Max") && u > 0) || (x <= c.P("Min") && u < 0) ? 0 : u;
    }
}
internal sealed class Pt1 : Continuous
{
    private double k, t;
    public override void Bind(Resolved r) { k = r["K"]; t = r["T"]; }
    public override void Output(Ctx c) => c.Y[0] = c.xs[c.xOff];
    public override void Derivative(Ctx c) => c.dxs[c.xOff] = (k * c.U[0] - c.xs[c.xOff]) / t;
}
internal sealed class Pt1T2 : Continuous
{
    public override int States(Resolved r) => 2;
    public override void Init(Ctx c) { if (!(c.P("T1") > 0 && c.P("T2") > 0)) throw new Exception("T1 und T2 müssen größer als 0 sein"); }
    public override void Output(Ctx c) => c.Y[0] = c.X[1];
    public override void Derivative(Ctx c)
    {
        c.Dx[0] = (c.P("K") * c.U[0] - c.X[0]) / c.P("T1");
        c.Dx[1] = (c.X[0] - c.X[1]) / c.P("T2");
    }
}
internal sealed class Pt2 : Continuous
{
    public override int States(Resolved r) => 2;
    public override void Init(Ctx c)
    {
        if (!(c.P("w0") > 0)) throw new Exception("w0 muss größer als 0 sein");
        if (!(c.P("D") >= 0)) throw new Exception("D darf nicht negativ sein");
    }
    private double k, d, w;
    public override void Bind(Resolved r) { k = r["K"]; d = r["D"]; w = r["w0"]; }
    public override void Output(Ctx c) => c.Y[0] = c.xs[c.xOff];
    public override void Derivative(Ctx c)
    {
        int o = c.xOff;
        double x0 = c.xs[o], x1 = c.xs[o + 1];
        c.dxs[o] = x1;
        c.dxs[o + 1] = w * w * (k * c.U[0] - x0) - 2 * d * w * x1;
    }
}
internal sealed class Dt1 : SimBlock
{
    public override int States(Resolved r) => 1;
    public override void Output(Ctx c) => c.Y[0] = c.P("K") / c.P("T") * (c.U[0] - c.X[0]);
    public override void Derivative(Ctx c) => c.Dx[0] = (c.U[0] - c.X[0]) / c.P("T");
}

/// <summary>Normierte Koeffizienten einer Übertragungsfunktion Zähler/Nenner (absteigende Potenzen)</summary>
public sealed record Tf(int N, double[] A, double[] B)
{
    public static Tf Of(double[] num, double[] den)
    {
        // führende Nullen weg, die letzte Stelle bleibt
        double[] d = TrimLeading(den), nn = TrimLeading(num);
        if (d.Length == 0 || d[0] == 0) throw new Exception("Übertragungsfunktion: Nenner ist null");
        if (nn.Length > d.Length) throw new Exception("Übertragungsfunktion: Zählergrad größer als Nennergrad (nicht kausal)");
        var n = d.Length - 1;
        var a = d.Select(x => x / d[0]).ToArray();
        var b = new double[n + 1 - nn.Length].Concat(nn.Select(x => x / d[0])).ToArray();
        return new Tf(n, a, b);
    }
    private static double[] TrimLeading(double[] v)
    {
        var i = 0;
        while (v.Length - i > 1 && v[i] == 0) i++;
        return v[i..];
    }
}
internal class TransferFcn : SimBlock
{
    private Tf tf = new(0, [1], [0]);
    /// <summary>Zähler und Nenner in absteigenden Potenzen von s</summary>
    protected virtual (double[] Num, double[] Den) Coeffs(Resolved r) => (V(r, "Zaehler"), V(r, "Nenner"));
    private Tf Of(Resolved r) { var (n, d) = Coeffs(r); return Tf.Of(n, d); }
    public override int States(Resolved r) { try { return Of(r).N; } catch { return 0; } }
    public override bool Feedthrough(Resolved r) { try { return Of(r).B[0] != 0; } catch { return true; } }
    protected static double[] V(Resolved r, string n) => r.V.TryGetValue(n, out var v) ? v : [];
    public override void Init(Ctx c) => tf = Of(c.R);
    public override void Output(Ctx c)
    {
        var (n, a, b) = tf;
        var x = c.X;
        var y = b[0] * c.U[0];
        for (var j = 1; j <= n; j++) y += (b[j] - a[j] * b[0]) * x[n - j];
        c.Y[0] = y;
    }
    public override void Derivative(Ctx c)
    {
        var (n, a, _) = tf;
        if (n == 0) return;
        var x = c.X;
        var dx = c.Dx;
        for (var i = 0; i < n - 1; i++) dx[i] = x[i + 1];
        var d = c.U[0];
        for (var j = 1; j <= n; j++) d -= a[j] * x[n - j];
        dx[n - 1] = d;
    }
}

/// <summary>PID in Parallel- und Idealform. X[0] ist der I-Anteil am Ausgang, X[1] der Filter des D-Anteils.</summary>
internal sealed class Pid(bool t1) : SimBlock
{
    private double e0;
    private bool ideal, iAktiv, dAktiv;
    private double kp, ki, tn, kd, tv, filter, aw, iMin, iMax, uMin, uMax;
    public override int States(Resolved r) => 2;
    public override void Bind(Resolved r)
    {
        ideal = r["Struktur"] == 1; iAktiv = r["I_aktiv"] > 0; dAktiv = r["D_aktiv"] > 0;
        kp = r["Kp"]; ki = r["Ki"]; tn = r["Tn"]; kd = r["Kd"]; tv = r["Tv"]; filter = t1 ? r["T1"] : r["N"];
        aw = r["AntiWindup"]; iMin = r["I_min"]; iMax = r["I_max"]; uMin = r["u_min"]; uMax = r["u_max"];
        two = r["Eingang"] == 1; wb = r["b"]; wc = r["c"];
    }
    // 2-DOF: Sollwert w und Istwert y; P-Anteil auf b·w − y, I-Anteil auf w − y, D-Anteil auf c·w − y
    private bool two;
    private double wb, wc;
    public override int Inputs(Resolved r) => r["Eingang"] == 1 ? 2 : 1;
    private (double p, double i, double d) Errors(Ctx c) => two ? (wb * c.U[0] - c.U[1], c.U[0] - c.U[1], wc * c.U[0] - c.U[1]) : (c.U[0], c.U[0], c.U[0]);
    private (double di, double n, double y) Calc(Ctx c)
    {
        var (ep, e, ed) = Errors(c);
        double ki = !iAktiv ? 0 : !ideal ? this.ki : tn > 0 ? kp / tn : 0;
        double kd = !dAktiv ? 0 : ideal ? kp * tv : this.kd;
        double x0 = c.xs[c.xOff], x1 = c.xs[c.xOff + 1];
        double i = aw == 1 ? Js.Clamp(x0, iMin, iMax) : x0;
        // Filterzeitkonstante mindestens eine Schrittweite: Der Filterzustand läuft immer mit (auch ohne D-Anteil),
        // mit Eigenwert −n. Bei h·n > 2,8 würde RK4 instabil (Euler schon ab 2).
        double n = t1 ? 1 / Math.Max(filter, c.H) : Math.Min(filter, 1 / c.H);
        return (ki * e, n, kp * ep + i + kd * n * (ed - x1));
    }
    public override void Init(Ctx c)
    {
        e0 = 0;
        if (ideal && iAktiv && !(tn > 0)) throw new Exception("Tn muss größer als 0 sein. Den I-Anteil schaltet I_aktiv ab");
    }
    public override void Output(Ctx c)
    {
        var e = Errors(c).i;
        if (c.Major)
        {
            // Hier und nicht in Update(): So gilt der neue I-Anteil schon in diesem Schritt
            if (!iAktiv || (aw == 3 && e * e0 < 0)) c.X[0] = 0;
            if (aw == 1) c.X[0] = Js.Clamp(c.X[0], iMin, iMax);
            if (e != 0) e0 = Js.Sign(e);
        }
        var y = Calc(c).y;
        c.Y[0] = aw == 2 ? Js.Clamp(y, uMin, uMax) : y;
    }
    public override void Derivative(Ctx c)
    {
        var (di, n, y) = Calc(c);
        var stop = aw == 2 && ((y >= uMax && di > 0) || (y <= uMin && di < 0));
        c.dxs[c.xOff] = stop ? 0 : di;
        c.dxs[c.xOff + 1] = n * (Errors(c).d - c.xs[c.xOff + 1]);
    }
}

/// <summary>Verlauf eines Signals für eine Totzeit: Werte der Hauptschritte, linear interpoliert (wie mp_model.c)</summary>
internal sealed class DelayLine
{
    // Felder statt List<double> und ein Merker für die letzte Fundstelle: Die gefragte Zeit läuft meist nur vorwärts.
    // Die Zeiten steigen streng, also liefert die Suche ab dem Merker dasselbe Intervall wie die Binärsuche.
    private double[] ts = new double[64], us = new double[64];
    private int count, hint, dropped;
    public void Clear() { count = 0; hint = 0; dropped = 0; }
    public double At(double t, double T, double initial)
    {
        var tq = t - T;
        if (count == 0 || tq < ts[0] - 1e-12) return initial;
        int hi = count - 1;
        if (tq >= ts[hi]) return us[hi];
        int lo;
        if (hint < hi && ts[hint] <= tq)
        {
            lo = hint;
            while (lo + 1 < hi && ts[lo + 1] <= tq) lo++;
        }
        else
        {
            lo = 0;
            while (hi - lo > 1) { var m = (lo + hi) >> 1; if (ts[m] <= tq) lo = m; else hi = m; }
        }
        hint = lo;
        return us[lo] + (tq - ts[lo]) / (ts[lo + 1] - ts[lo]) * (us[lo + 1] - us[lo]);
    }
    public void Push(double t, double u, double T, double h)
    {
        if (count == ts.Length) { Array.Resize(ref ts, count * 2); Array.Resize(ref us, count * 2); }
        ts[count] = t; us[count] = u; count++;
        // nicht mehr benötigte Werte verwerfen
        // Die Grenze wandert nur vorwärts (t steigt): ab der letzten Stelle weiterzählen statt jedes Mal von vorn
        var drop = dropped;
        while (drop < count - 2 && ts[drop + 1] < t - T - h) drop++;
        dropped = drop;
        if (drop > 1000)
        {
            Array.Copy(ts, drop, ts, 0, count - drop); Array.Copy(us, drop, us, 0, count - drop);
            count -= drop; hint = Math.Max(0, hint - drop); dropped = 0;
        }
    }
}
internal sealed class TransportDelay : SimBlock, IDelayBlock
{
    public double Delay => tt > 0 ? tt : 0;
    public double Undelayed(Ctx c) => c.U[0];
    private readonly DelayLine line = new();
    public override bool Feedthrough(Resolved r) => !(r["Totzeit"] > 0);
    private double tt, y0;
    public override void Bind(Resolved r) { tt = r["Totzeit"]; y0 = r["Anfangswert"]; }
    public override void Init(Ctx c) => line.Clear();
    public override void Output(Ctx c) => c.Y[0] = tt > 0 ? line.At(c.T, tt, y0) : c.U[0];
    public override void Update(Ctx c) => line.Push(c.T, c.U[0], tt, c.H);
}

/// <summary>PTn-Glied aus Ersatztotzeit T_E und Ausgleichszeit T_B nach Strejc (web/src/engine/ptn.ts).</summary>
public static class PtnMath
{
    public const int MaxOrder = 10;
    public static (double Te, double Tb) Shape(int n)
    {
        if (n <= 1) return (0, 1);
        var a = n - 1;
        double fact = 1, sum = 1, term = 1;
        for (var k = 1; k <= a; k++) { fact *= k; term *= (double)a / k; sum += term; }
        double h = 1 - Math.Exp(-a) * sum, slope = Math.Pow(a, a) * Math.Exp(-a) / fact;
        var tb = 1 / slope;
        return (a - h * tb, tb);
    }
    public static (int N, double T, double Tt) Strejc(double te, double tb)
    {
        if (!(tb > 0)) throw new Exception("T_B muss größer als 0 sein");
        if (!(te >= 0)) throw new Exception("T_E darf nicht negativ sein");
        var r = te / tb;
        var n = 1;
        for (var k = 2; k <= MaxOrder; k++) { var s = Shape(k); if (s.Te / s.Tb <= r + 1e-12) n = k; }
        var sh = Shape(n);
        var T = tb / sh.Tb;
        return (n, T, Math.Max(0, te - sh.Te * T));
    }
    public static (int N, double T, double Tt) Of(Resolved p)
    {
        if (p["Eingabe"] != 1) return Strejc(p["T_E"], p["T_B"]);
        var n = p["n"];
        if (!(Js.IsInteger(n) && n >= 1 && n <= 20)) throw new Exception("n: ganze Zahl von 1 bis 20");
        if (!(p["T"] > 0)) throw new Exception("T muss größer als 0 sein");
        if (!(p["Totzeit"] >= 0)) throw new Exception("Totzeit darf nicht negativ sein");
        return ((int)n, p["T"], p["Totzeit"]);
    }
}
internal sealed class Ptn : SimBlock, IDelayBlock
{
    private (int N, double T, double Tt) q;
    public double Delay => q.Tt > 0 ? q.Tt : 0;
    public double Undelayed(Ctx c) => c.xs[c.xOff + q.N - 1];
    private double m;
    private readonly DelayLine line = new();
    public override int States(Resolved r) { try { return PtnMath.Of(r).N; } catch { return 1; } }
    public override bool Feedthrough(Resolved r) => false;
    public override void Init(Ctx c)
    {
        q = PtnMath.Of(c.R);
        if (c.X.Length != q.N) throw new Exception("Ordnung passt nicht zu den Zuständen");
        line.Clear(); m = 0;
    }
    public override void Output(Ctx c)
    {
        var last = c.xs[c.xOff + q.N - 1];
        if (c.Major) m = last;
        c.Y[0] = q.Tt > 0 ? line.At(c.T, q.Tt, 0) : last;
    }
    private double k;
    public override void Bind(Resolved r) => k = r["K"];
    public override void Derivative(Ctx c)
    {
        double[] x = c.xs, dx = c.dxs;
        int o = c.xOff;
        double T = q.T;
        dx[o] = (k * c.U[0] - x[o]) / T;
        for (var i = 1; i < q.N; i++) dx[o + i] = (x[o + i - 1] - x[o + i]) / T;
    }
    public override void Update(Ctx c) { if (q.Tt > 0) line.Push(c.T, m, q.Tt, c.H); }
}

// ---- Diskret ----------------------------------------------------------------------------------------------
internal sealed class DiscretePid : SimBlock
{
    // Integrator des I-Anteils und Integrator im Filter des D-Anteils, dazu die Werte für den nächsten Abtastschritt
    private double xi, xf, nextI, nextF, u;
    private bool pending;
    public override int Inputs(Resolved r) => r["Eingang"] == 1 ? 2 : 1;
    public override void Init(Ctx c)
    {
        xi = xf = u = 0; pending = false;
        if (!(c.P("Abtastzeit") > 0)) throw new Exception("Die Abtastzeit muss größer als 0 sein");
        if (c.P("Begrenzung") > 0 && !(c.P("u_min") < c.P("u_max"))) throw new Exception("u_min muss kleiner als u_max sein");
    }
    /// <summary>Parallelform u = Kp·(b·w − y) + Ki·F(z)·(w − y) + Kd·N/(1 + N·F(z))·(c·w − y). F(z): Ts/(z−1) Vorwärts-,
    /// Ts·z/(z−1) Rückwärts-Euler, Ts/2·(z+1)/(z−1) Trapez. Mit einem Eingang ist e = w − y der Regelfehler.</summary>
    public override void Output(Ctx c)
    {
        if (c.Major && Js.Hit(c.T, c.P("Abtastzeit")))
        {
            double ts = c.P("Abtastzeit"), kp = c.P("Kp"), ki = c.P("Ki"), kd = c.P("Kd"), n = c.P("N");
            double g = c.P("Methode") switch { 1 => 1, 2 => 0.5, _ => 0 };
            double ep, ei, ed;
            if (c.P("Eingang") == 1) { double w = c.U[0], y = c.U[1]; ep = c.P("b") * w - y; ei = w - y; ed = c.P("c") * w - y; }
            else ep = ei = ed = c.U[0];
            double i = xi + g * ki * ts * ei;
            double d = (kd * n * ed - n * xf) / (1 + g * n * ts);
            double v = kp * ep + i + d, sat = c.P("Begrenzung") > 0 ? Js.Clamp(v, c.P("u_min"), c.P("u_max")) : v;
            double dI = c.P("Begrenzung") > 0 ? c.P("AntiWindup") switch
            {
                // Clamping: nicht weiter integrieren, solange die Stellgröße am Anschlag steht und der Fehler weiter hineindrückt
                1 => sat != v && Math.Sign(ki * ei) == Math.Sign(v - sat) ? 0 : ki * ei,
                // Back-Calculation: der Integrator läuft mit Kb zurück, bis die Stellgröße wieder im Bereich ist
                2 => ki * ei + c.P("Kb") * (sat - v),
                _ => ki * ei,
            } : ki * ei;
            nextI = xi + ts * dI; nextF = xf + ts * d; pending = true;
            u = sat;
        }
        c.Y[0] = u;
    }
    public override void Update(Ctx c)
    {
        if (pending && Js.Hit(c.T, c.P("Abtastzeit"))) { xi = nextI; xf = nextF; pending = false; }
    }
}
internal sealed class UnitDelay : SimBlock
{
    private double m;
    private double? next;
    public override bool Feedthrough(Resolved r) => false;
    public override void Init(Ctx c) { m = c.P("Anfangswert"); next = null; }
    // neuer Wert erst ab dem nächsten Abtastzeitpunkt sichtbar: y(k) = u(k−1)
    public override void Output(Ctx c)
    {
        if (c.Major && next is double v && Js.Hit(c.T, c.P("Abtastzeit"))) { m = v; next = null; }
        c.Y[0] = m;
    }
    public override void Update(Ctx c) { if (Js.Hit(c.T, c.P("Abtastzeit"))) next = c.U[0]; }
}
internal sealed class Zoh : SimBlock
{
    private double m;
    public override void Init(Ctx c) => m = 0;
    public override void Output(Ctx c) { if (c.Major && Js.Hit(c.T, c.P("Abtastzeit"))) m = c.U[0]; c.Y[0] = m; }
}
internal sealed class DiscreteIntegrator : SimBlock
{
    private double m;
    private double? next;
    public override bool Feedthrough(Resolved r) => false;
    public override void Init(Ctx c) { m = c.P("Anfangswert"); next = null; }
    // Vorwärts-Euler: y(k) = y(k−1) + K·T·u(k−1)
    public override void Output(Ctx c)
    {
        if (c.Major && next is double v && Js.Hit(c.T, c.P("Abtastzeit"))) { m = v; next = null; }
        c.Y[0] = m;
    }
    public override void Update(Ctx c) { if (Js.Hit(c.T, c.P("Abtastzeit"))) next = m + c.P("K") * c.P("Abtastzeit") * c.U[0]; }
}
internal sealed class AdcSampling : SimBlock
{
    private double m;
    public override void Init(Ctx c)
    {
        if (!(c.P("Max") > c.P("Min"))) throw new Exception("Min muss kleiner als Max sein");
        var bits = c.P("Bits");
        if (!(Js.IsInteger(bits) && bits >= 1 && bits <= 24)) throw new Exception("Bits: ganze Zahl von 1 bis 24");
        m = 0;
    }
    public override void Output(Ctx c)
    {
        if (c.Major && Js.Hit(c.T, c.P("Abtastintervall")))
        {
            double lsb = (c.P("Max") - c.P("Min")) / (Math.Pow(2, c.P("Bits")) - 1), u = Js.Clamp(c.U[0], c.P("Min"), c.P("Max"));
            m = c.P("Min") + Math.Floor((u - c.P("Min")) / lsb + 0.5) * lsb;
        }
        c.Y[0] = m;
    }
}

/// <summary>Kennlinie (1-D-Lookup), dieselben Formeln wie web/src/engine/lookup.ts und firmware/common/mp_model.c</summary>
public static class LookupMath
{
    public static string? Problem(double[] x, double[] y)
    {
        if (x.Length == 0) return "Die Kennlinie braucht mindestens einen Stützpunkt";
        if (x.Length != y.Length) return $"Verschieden viele x- und y-Werte ({x.Length} und {y.Length})";
        if (!x.Concat(y).All(double.IsFinite)) return "Stützpunkte müssen Zahlen sein";
        for (var k = 1; k < x.Length; k++)
            if (!(x[k] > x[k - 1])) return $"x muss streng steigen (Zeile {k + 1}: {Num(x[k])} nach {Num(x[k - 1])})";
        return null;
    }
    private static string Num(double v) => v.ToString("R", System.Globalization.CultureInfo.InvariantCulture);

    public static double[] SplineM(double[] x, double[] y)
    {
        var n = x.Length;
        var m = new double[n];
        if (n < 3) return m;
        double[] c = new double[n], d = new double[n];
        for (var i = 1; i < n - 1; i++)
        {
            double h0 = x[i] - x[i - 1], h1 = x[i + 1] - x[i], r = 6 * ((y[i + 1] - y[i]) / h1 - (y[i] - y[i - 1]) / h0);
            var piv = 2 * (h0 + h1) - h0 * c[i - 1];
            c[i] = h1 / piv;
            d[i] = (r - h0 * d[i - 1]) / piv;
        }
        for (var i = n - 2; i > 0; i--) m[i] = d[i] - c[i] * m[i + 1];
        return m;
    }

    public static double Lookup(double u, double[] x, double[] y, double[] m, double mode, double extrapolate)
    {
        var n = x.Length;
        if (n == 1) return y[0];
        double Linear(int i) => y[i] + (y[i + 1] - y[i]) * (u - x[i]) / (x[i + 1] - x[i]);
        var extra = extrapolate != 0 && !double.IsNaN(extrapolate) && mode != 1;
        if (u <= x[0]) return extra ? Linear(0) : y[0];
        if (u >= x[n - 1]) return extra ? Linear(n - 2) : y[n - 1];
        int lo = 0, hi = n - 1;
        while (hi - lo > 1) { var k = (lo + hi) >> 1; if (x[k] <= u) lo = k; else hi = k; }
        if (mode == 1) return y[lo];
        if (mode != 2) return Linear(lo);
        double h = x[hi] - x[lo], a = (x[hi] - u) / h, b = (u - x[lo]) / h;
        return a * y[lo] + b * y[hi] + ((a * a * a - a) * m[lo] + (b * b * b - b) * m[hi]) * h * h / 6;
    }
}
internal sealed class LookupBlock : SimBlock
{
    private double[] m = [], x = [], y = [];
    public override void Init(Ctx c)
    {
        x = c.V("X"); y = c.V("Y");
        var problem = LookupMath.Problem(x, y);
        if (problem != null) throw new Exception(problem);
        m = c.P("Interpolation") == 2 ? LookupMath.SplineM(x, y) : new double[x.Length];
    }
    public override void Output(Ctx c) => c.Y[0] = LookupMath.Lookup(c.U[0], x, y, m, c.P("Interpolation"), c.P("Extrapolation"));
}

// ---- Senken, Submodelle, Hardware ------------------------------------------------------------------------
/// <summary>Scope; XY-Graph: Scope mit zwei Eingängen (x, y), die Ansicht trägt y über x auf</summary>
internal sealed class Scope(int fixedInputs = 0) : SimBlock
{
    public override int Inputs(Resolved r) => fixedInputs > 0 ? fixedInputs : (int)Math.Max(1, Math.Min(8, Simulator.JsRound(r["Eingaenge"])));
    public override int Outputs(Resolved r) => 0;
    public override bool ScalarOnly => fixedInputs > 0;
    /// <summary>Vektoren: je Element ein Kanal</summary>
    public override int[]? Widths(Resolved r, int[] inputs) => fixedInputs > 0 ? null : [];
    public override void Output(Ctx c) { }
}
/// <summary>Anzeigen, To Workspace, FFT und Hardware-Ausgänge: zeichnen Eingang 0 auf</summary>
internal sealed class Recorder : SimBlock
{
    public override int Outputs(Resolved r) => 0;
    public override bool Record => true;
    public override bool ScalarOnly => true;
    public override void Output(Ctx c) { }
}
/// <summary>RGB-LED auf der Platine: zeichnet die Farbe als R·65536 + G·256 + B auf, jeder Kanal 0…255 (begrenzt, gerundet)</summary>
internal sealed class RgbLed : SimBlock
{
    public override int Inputs(Resolved r) => 3;
    public override int Outputs(Resolved r) => 0;
    public override bool Record => true;
    public override bool ScalarOnly => true;
    public override void Output(Ctx c) { }
    public override double Recorded(double[] u, double t)
    {
        var packed = 0.0;
        foreach (var v in u)
        {
            if (double.IsNaN(v)) return double.NaN;
            packed = packed * 256 + Math.Clamp(Math.Round(v, MidpointRounding.AwayFromZero), 0, 255);
        }
        return packed;
    }
}
/// <summary>
/// Trigger: Schmitt-Trigger auf dem Eingang (Schwelle ± Hysterese/2), ausgewertet in jedem Hauptschritt. Aufgezeichnet wird 0,
/// bis die gewählte Flanke kommt (Flanke 0 steigend, 1 fallend, 2 beide), dann 1. Gleiche Regel in firmware/common/mp_model.c.
/// </summary>
internal abstract class Trigger : SimBlock
{
    private bool started, high, fired;
    protected double At;
    private double edge, threshold, hysteresis;
    protected double Time;
    public override int Outputs(Resolved r) => 0;
    public override bool Record => true;
    public override bool ScalarOnly => true;
    public override void Bind(Resolved r) { edge = r["Flanke"]; threshold = r["Schwelle"]; hysteresis = Math.Abs(r["Hysterese"]); Time = Math.Max(0, r[TimeParam]); }
    protected abstract string TimeParam { get; }
    public override void Init(Ctx c) { started = high = fired = false; }
    public override void Output(Ctx c) { }
    protected bool Fired(double u, double t)
    {
        // Flanke 3 (Simulation beenden): jeder Wert ungleich 0
        if (edge == 3) { if (!fired && u != 0 && !double.IsNaN(u)) { fired = true; At = t; } return fired; }
        if (!started) { started = true; high = u >= threshold; return fired; }
        var now = high ? !(u < threshold - hysteresis / 2) : u >= threshold + hysteresis / 2;
        if (now != high)
        {
            high = now;
            if (!fired && (edge == 2 || (edge == 0) == now)) { fired = true; At = t; }
        }
        return fired;
    }
}
/// <summary>Bis zur Flanke ist der Lauf „scharf“: Es bleibt nur der Vorlauf vor der Flanke (web/src/engine/trigger.ts schneidet zu)</summary>
internal sealed class TriggerStart : Trigger
{
    protected override string TimeParam => "Vorlauf";
    public override double Recorded(double[] u, double t) => Fired(u[0], t) ? 1 : 0;
}
/// <summary>Beendet den Lauf, Nachlauf Sekunden nach der Flanke</summary>
internal class TriggerStop : Trigger
{
    protected override string TimeParam => "Nachlauf";
    public override double Recorded(double[] u, double t) => Fired(u[0], t) && t >= At + Time - 1e-9 ? 1 : 0;
}
// ---- Signalführung ---------------------------------------------------------------------------------
/// <summary>Simulation beenden: sobald der Eingang ungleich 0 ist (Trigger Stop mit Flanke 3 ohne Nachlauf; auf dem Gerät ebenso)</summary>
internal sealed class StopSimulation : TriggerStop
{
    public override void Bind(Resolved r)
    {
        var p = new Resolved(new Dictionary<string, double> { ["Flanke"] = 3, ["Schwelle"] = 0, ["Hysterese"] = 0, ["Nachlauf"] = 0 });
        base.Bind(p);
    }
}
internal sealed class Terminator : SimBlock
{
    public override int Outputs(Resolved r) => 0;
    public override void Output(Ctx c) { }
}
/// <summary>Fasst die Eingänge (Skalare oder Vektoren) zu einem Vektor zusammen</summary>
internal sealed class Mux : SimBlock
{
    public override int Inputs(Resolved r) => (int)Math.Max(2, Math.Min(16, Simulator.JsRound(r["Eingaenge"])));
    public override int[] Widths(Resolved r, int[] inputs) => [inputs.Sum()];
    public override void Output(Ctx c) => c.U.CopyTo(c.Y, 0);
}
/// <summary>Teilt einen Vektor gleichmäßig auf die Ausgänge auf (Breite 6 auf 3 Ausgänge: je 2)</summary>
internal sealed class Demux : SimBlock
{
    public override int Outputs(Resolved r) => (int)Math.Max(2, Math.Min(16, Simulator.JsRound(r["Ausgaenge"])));
    public override int[] Widths(Resolved r, int[] inputs)
    {
        var n = Outputs(r);
        if (inputs[0] == 1) return Enumerable.Repeat(1, n).ToArray(); // offen oder skalar: kein Fehler, der erste Ausgang bekommt das Signal
        if (inputs[0] % n != 0) throw new ArgumentException($"Ein Signal der Breite {inputs[0]} lässt sich nicht gleichmäßig auf {n} Ausgänge aufteilen");
        return Enumerable.Repeat(inputs[0] / n, n).ToArray();
    }
    public override void Output(Ctx c) => c.U.CopyTo(c.Y, 0);
}

internal sealed class Submodel : SimBlock
{
    public override int Inputs(Resolved r) => 0;
    public override int Outputs(Resolved r) => 0;
    public override void Output(Ctx c) { }
}
internal sealed class PassThrough : SimBlock { public override void Output(Ctx c) => c.Y[0] = c.U[0]; }
internal sealed class DigitalIn : Source
{
    public override void Output(Ctx c)
    {
        var v = c.Hw?.Read((int)c.P("Pin"), c.T) ?? c.P("Testwert");
        c.Y[0] = c.P("Invertiert") > 0 ? 1 - v : v;   // low-aktiv, z. B. der BOOT-Taster an GPIO 0
    }
}
/// <summary>Inkrementalgeber: Das Gerät liefert den Zählerstand modulo 65536; aufsummiert wird die Differenz (wie encoder_out in mp_model.c)</summary>
internal sealed class EncoderIn : Source
{
    private double count;
    private int last = -1;
    public override void Init(Ctx c) { count = 0; last = -1; }
    public override void Output(Ctx c)
    {
        var raw = c.Hw?.Read((int)c.P("PinA"), c.T);
        if (raw is not double v) { c.Y[0] = c.P("Testwert") * c.P("Faktor"); return; }
        if (c.Major)
        {
            int r = (int)v & 0xFFFF;
            count += last < 0 ? (short)r : (short)(ushort)(r - last);
            last = r;
        }
        c.Y[0] = count * c.P("Faktor");
    }
}
/// <summary>Drehzahl in 1/min aus dem Pulszähler des Geräts (Zählerstand mod 65536): Pulse seit dem letzten Hauptschritt
/// / Pulse je Umdrehung / Zeit · 60. Erster Wert 0; ohne Gerät der Testwert.</summary>
internal sealed class PulseIn : Source
{
    private int last = -1;
    private double t0, rpm;
    public override void Init(Ctx c) { last = -1; rpm = 0; }
    public override void Output(Ctx c)
    {
        var raw = c.Hw?.Read((int)c.P("Pin"), c.T);
        if (raw is not double v) { c.Y[0] = c.P("Testwert"); return; }
        if (c.Major)
        {
            int r = (int)v & 0xFFFF;
            if (last >= 0 && c.T > t0) rpm = (ushort)(r - last) / Math.Max(1e-9, c.P("PulseJeUmdrehung")) / (c.T - t0) * 60;
            if (last < 0 || c.T > t0) { last = r; t0 = c.T; }
        }
        c.Y[0] = rpm;
    }
}
/// <summary>Kennlinie messen: gibt den Stellwert u aus (Parameter Startwert, im Messlauf von der Kennlinien-App gestellt)
/// und zeichnet den Messwert y am Eingang auf. Ohne Direktdurchgriff: u hängt nicht von y ab, der Kreis über die Strecke ist erlaubt.</summary>
internal sealed class CharacteristicSweep : SimBlock
{
    private double u;
    public override bool Feedthrough(Resolved r) => false;
    public override bool Record => true;
    public override bool ScalarOnly => true;
    public override void Bind(Resolved r) => u = r["Startwert"];
    public override void Output(Ctx c) => c.Y[0] = u;
}
internal sealed class AnalogIn : Source
{
    public override void Output(Ctx c) => c.Y[0] = c.P("Min") + (c.Hw?.Read((int)c.P("Pin"), c.T) ?? c.P("Testwert")) * (c.P("Max") - c.P("Min")) / 4095;
}

/// <summary>Sensor an I2C oder 1-Wire (Blöcke „I2C-Sensor“ und „DS18B20“, web/src/engine/sensors.ts). In Echtzeit liefert das
/// Gerät die letzte Messung je Wert unter einem Schlüssel (Key); ohne Gerät gelten die Testwerte.</summary>
internal sealed class SensorBlock : Source
{
    /// <summary>Wie I2C_CHIPS in sensors.ts, in der Reihenfolge der Auswahl: Nummer des Chips, Standardadresse, Testwerte</summary>
    private static readonly (int Id, int Addr, double[] Test)[] Chips =
    [
        (1, 0x38, [22, 45]), (2, 0x38, [22, 45]), (3, 0x23, [300]), (4, 0x76, [22, 1013.25, 45]), (5, 0x77, [22, 1013.25, 45, 50]),
        (6, 0x5a, [400, 0]), (7, 0x40, [22, 45]), (8, 0x6a, [0, 0, 9.81, 0, 0, 0, 25]), (9, 0x68, [0, 0, 9.81, 0, 0, 0, 25]),
        (10, 0x28, [0, 22]), (11, 0x29, [200]), (12, 0x48, [0, 0, 0, 0]), (13, 0x29, [1000, 400, 300, 300]), (15, 0x18, [21]),
    ];
    private const int Ds18b20 = 14, Ds2482 = 15, Ms4525 = 10;
    private int chip, bus, addr, index;
    private double[] test = [];

    private static (int Id, int Addr, double[] Test) ChipOf(Resolved r) => Chips[(int)Math.Clamp(Simulator.JsRound(double.IsNaN(r["Chip"]) ? 3 : r["Chip"]), 0, Chips.Length - 1)];
    private static bool OneWire(Resolved r) => double.IsNaN(r["Chip"]);   // DS18B20 hat keinen Parameter Chip
    public override int Outputs(Resolved r) => OneWire(r) ? 1 : ChipOf(r).Test.Length;

    /// <summary>Wie sensorKey in sensors.ts</summary>
    public static int Key(int chip, int bus, int addr, int index, int k) => (1 << 30) + (k << 27) + (chip << 22) + (bus << 14) + (addr << 7) + index;

    public override void Init(Ctx c)
    {
        static int Round(double v, int d) => double.IsNaN(v) ? d : (int)Simulator.JsRound(v);
        if (OneWire(c.R))
        {
            chip = Ds18b20; bus = Round(c.P("Pin"), 26); addr = 0; index = Round(c.P("Nummer"), 0);
            test = [c.P("Testwert")];
            return;
        }
        var q = ChipOf(c.R);
        chip = q.Id; bus = Round(c.P("Bus"), 0) + 1; addr = Round(c.P("Adresse"), 0) is var a && a != 0 ? a : q.Addr;
        index = chip == Ds2482 ? Round(c.P("Nummer"), 0) : chip == Ms4525 ? Round(c.P("Messbereich_psi"), 1) : 0;
        var t = c.V("Testwerte");
        if (t.Length != 0 && t.Length != q.Test.Length) throw new Exception($"Testwerte: {q.Test.Length} Werte (einer je Ausgang) oder leer");
        test = t.Length != 0 ? t : q.Test;
    }

    public override void Output(Ctx c)
    {
        for (var k = 0; k < c.Y.Length; k++) c.Y[k] = c.Hw?.Read(Key(chip, bus, addr, index, k), c.T) ?? test[k];
    }
}

/// <summary>USB-Leistungsmesser am Rechner (web/src/hw/power-meter.ts): Spannung, Strom, Leistung. In Echtzeit kommen die
/// neuesten Messwerte unter den Schlüsseln von powerKey (Chip 31, den es bei den Sensoren nicht gibt), sonst gelten die Testwerte.</summary>
internal sealed class PowerMeterBlock : Source
{
    private const int Chip = 31;
    public override int Outputs(Resolved r) => 3;
    public override void Output(Ctx c)
    {
        double u = c.P("Testspannung"), i = c.P("Teststrom");
        c.Y[0] = Read(c, 0) ?? u;
        c.Y[1] = Read(c, 1) ?? i;
        c.Y[2] = Read(c, 2) ?? u * i;
    }
    private static double? Read(Ctx c, int k) => c.Hw?.Read(SensorBlock.Key(Chip, 0, 0, 0, k), c.T);
}

/// <summary>Sensor der Factory in a Box (web/src/engine/fiab.ts): In Echtzeit liefert die Factory Control Unit die Werte unter
/// den Schlüsseln von fiabKey (Chip 30, den es bei den Sensoren nicht gibt), sonst gelten die Testwerte.</summary>
internal sealed class FiabInput(int sensor, int values) : Source
{
    private double[] test = [];
    public override int Outputs(Resolved r) => values;
    public override void Init(Ctx c)
    {
        if (values == 1) return;   // ein Wert: einstellbarer Parameter Testwert
        test = c.V("Testwerte");
        if (test.Length == 0) test = new double[values];
        if (test.Length != values) throw new Exception($"Testwerte: {values} Werte (einer je Ausgang) oder leer");
    }
    public override void Output(Ctx c)
    {
        for (var k = 0; k < values; k++) c.Y[k] = c.Hw?.Read((1 << 30) + (30 << 22) + sensor * 16 + k, c.T) ?? (values == 1 ? c.P("Testwert") : test[k]);
    }
}
/// <summary>Umrichter der Factory in a Box: zeichnet den Sollwert in % auf (-100 … 100), eingeschaltet um 1000 verschoben
/// (DRIVE_ON in web/src/engine/fiab.ts)</summary>
internal sealed class FiabDrive : SimBlock
{
    public override int Inputs(Resolved r) => 2;
    public override int Outputs(Resolved r) => 0;
    public override bool Record => true;
    public override bool ScalarOnly => true;
    public override void Output(Ctx c) { }
    public override double Recorded(double[] u, double t) => double.IsNaN(u[0]) ? double.NaN : Math.Clamp(u[1], -100, 100) + (u[0] >= 0.5 ? 1000 : 0);
}

// ---- Weitere Quellen, Mathematik, Logik, Unstetigkeiten, Signalführung (wie in mp_model.c) ---------------------
/// <summary>Periodisch wiederholte, stückweise lineare Folge; Periode ist die letzte Zeit</summary>
internal sealed class RepeatingSequence : Source
{
    private double[] t = [], y = [];
    public override void Init(Ctx c)
    {
        t = c.V("Zeiten"); y = c.V("Werte");
        if (t.Length != y.Length || t.Length < 2) throw new Exception("Zeiten und Werte: gleich viele, mindestens zwei");
        if (t[0] != 0) throw new Exception("Zeiten: die erste Zeit muss 0 sein");
        for (var i = 1; i < t.Length; i++) if (t[i] < t[i - 1]) throw new Exception("Zeiten: dürfen nicht fallen");
        if (!(t[^1] > 0)) throw new Exception("Zeiten: die letzte Zeit (Periode) muss größer als 0 sein");
    }
    public override void Output(Ctx c) => c.Y[0] = At(t, y, c.T);
    /// <summary>Wert zur Zeit tt; bei doppelten Zeiten gilt der spätere Wert (Sprung)</summary>
    public static double At(double[] t, double[] y, double tt)
    {
        double p = t[^1], s = tt - p * Math.Floor(tt / p);
        if (s >= p) s = 0;
        int k = 0;
        while (k + 2 < t.Length && t[k + 1] <= s) k++;
        double dt = t[k + 1] - t[k];
        return dt > 0 ? y[k] + (y[k + 1] - y[k]) * (s - t[k]) / dt : y[k + 1];
    }
}
/// <summary>
/// Signalverlauf (Signal Editor): Punkte (Zeit, Wert), dazwischen linear oder als Treppe; nach dem letzten Punkt
/// halten, wiederholen oder 0. Wird in eine Wiederholte Folge umgerechnet (Expand), so rechnet auch das Gerät.
/// </summary>
internal sealed class SignalEditor : Source
{
    /// <summary>Periode, wenn nicht wiederholt wird: lang genug für jeden Lauf, als float genau darstellbar</summary>
    public const double Never = 1e9;
    private double[] t = [], y = [];
    public override void Init(Ctx c) => (t, y) = Expand(c.V("Zeiten"), c.V("Werte"), c.P("Interpolation") == 1, (int)c.P("Ende"));
    public override void Output(Ctx c) => c.Y[0] = RepeatingSequence.At(t, y, c.T);
    /// <summary>Stützpunkte der Wiederholten Folge. Ende: 0 halten, 1 wiederholen, 2 null</summary>
    public static (double[] T, double[] Y) Expand(double[] t, double[] y, bool stairs, int end)
    {
        if (t.Length != y.Length || t.Length == 0) throw new Exception("Zeiten und Werte: gleich viele, mindestens ein Punkt");
        if (t[0] < 0) throw new Exception("Zeiten: nicht negativ");
        for (var i = 1; i < t.Length; i++) if (t[i] < t[i - 1]) throw new Exception("Zeiten: dürfen nicht fallen");
        if (end == 1 && !(t[^1] > 0)) throw new Exception("Zeiten: zum Wiederholen muss die letzte Zeit (Periode) größer als 0 sein");
        var T = new List<double>(); var Y = new List<double>();
        void Add(double a, double b) { T.Add(a); Y.Add(b); }
        if (t[0] > 0) Add(0, y[0]);
        for (var i = 0; i < t.Length; i++)
        {
            if (stairs && i > 0) Add(t[i], y[i - 1]);
            Add(t[i], y[i]);
        }
        if (end == 2) Add(t[^1], 0);
        if (end != 1) Add(Math.Max(Never, t[^1] + 1), end == 2 ? 0 : Y[^1]);
        return (T.ToArray(), Y.ToArray());
    }
}
/// <summary>Rechteck mit dem Tastgrad vom Eingang</summary>
internal sealed class PwmGenerator : SimBlock
{
    public override void Output(Ctx c)
    {
        double f = c.P("Frequenz_Hz"), d = c.U[0] * (c.P("Eingang") == 1 ? 0.01 : 1);
        if (!(f > 0)) { c.Y[0] = 0; return; }
        double ph = c.T * f - Math.Floor(c.T * f + 1e-9);
        c.Y[0] = ph < d - 1e-9 ? c.P("Amplitude") : 0;
    }
}
internal sealed class MinMax : SimBlock
{
    public override int Inputs(Resolved r) => (int)Math.Max(2, Math.Min(8, Simulator.JsRound(r["Eingaenge"])));
    public override void Output(Ctx c)
    {
        var v = c.U[0];
        for (var i = 1; i < c.U.Length; i++) v = c.P("Funktion") == 1 ? Math.Max(v, c.U[i]) : Math.Min(v, c.U[i]);
        c.Y[0] = v;
    }
}
internal sealed class Divide : SimBlock
{
    public override int Inputs(Resolved r) => 2;
    public override void Output(Ctx c) => c.Y[0] = c.U[0] / c.U[1];
}
/// <summary>Vergleich zweier Eingänge oder mit einer Konstanten; Operator: == ≠ &lt; ≤ &gt; ≥</summary>
internal sealed class Relational(bool constant) : SimBlock
{
    public override int Inputs(Resolved r) => constant ? 1 : 2;
    public override void Output(Ctx c)
    {
        double a = c.U[0], b = constant ? c.P("Konstante") : c.U[1];
        c.Y[0] = Compare((int)c.P("Operator"), a, b) ? 1 : 0;
    }
    public static bool Compare(int op, double a, double b) => op switch { 0 => a == b, 1 => a != b, 2 => a < b, 3 => a <= b, 4 => a > b, _ => a >= b };
}
internal sealed class Logical : SimBlock
{
    public override int Inputs(Resolved r) => r["Operator"] == 5 ? 1 : (int)Math.Max(2, Math.Min(8, Simulator.JsRound(r["Eingaenge"])));
    public override void Output(Ctx c)
    {
        int n = 0;
        foreach (var u in c.U) if (u != 0 && !double.IsNaN(u)) n++;
        bool y = (int)c.P("Operator") switch { 0 => n == c.U.Length, 1 => n > 0, 2 => n % 2 == 1, 3 => n < c.U.Length, 4 => n == 0, _ => n == 0 };
        c.Y[0] = y ? 1 : 0;
    }
}
internal sealed class Quantizer : SimBlock
{
    public override void Output(Ctx c)
    {
        double q = c.P("Intervall");
        c.Y[0] = q > 0 ? q * Math.Round(c.U[0] / q, MidpointRounding.AwayFromZero) : c.U[0];
    }
}
/// <summary>Lose: Der Ausgang bleibt stehen, bis der Eingang die halbe Breite des Spiels überwunden hat. Gemerkt wird im Hauptschritt.</summary>
internal sealed class Backlash : SimBlock
{
    private double y;
    public override void Init(Ctx c) => y = c.P("Anfangswert");
    public override void Output(Ctx c)
    {
        double w = Math.Abs(c.P("Totgang")) / 2, v = Js.Clamp(y, c.U[0] - w, c.U[0] + w);
        if (c.Major) y = v;
        c.Y[0] = v;
    }
}
internal sealed class ManualSwitch : SimBlock
{
    public override int Inputs(Resolved r) => 2;
    public override void Output(Ctx c) => c.Y[0] = c.P("Stellung") == 1 ? c.U[1] : c.U[0];
}
internal sealed class MultiportSwitch : SimBlock
{
    public override int Inputs(Resolved r) => 1 + (int)Math.Max(2, Math.Min(7, Simulator.JsRound(r["Eingaenge"])));
    public override void Output(Ctx c)
    {
        int n = c.U.Length - 1;
        double k = Simulator.JsRound(c.U[0]) - (c.P("Zaehlung") == 1 ? 0 : 1);
        c.Y[0] = double.IsNaN(k) ? double.NaN : c.U[1 + (int)Js.Clamp(k, 0, n - 1)];
    }
}
/// <summary>du/dt als Differenzenquotient zum letzten Hauptschritt (wie Simulinks Derivative); im ersten Schritt 0</summary>
internal sealed class Derivative : SimBlock
{
    private double u0, t0, last;
    private bool started;
    public override void Init(Ctx c) { started = false; last = 0; }
    public override void Output(Ctx c)
    {
        if (started && c.T > t0) last = (c.U[0] - u0) / (c.T - t0);
        c.Y[0] = started ? last : 0;
    }
    public override void Update(Ctx c) { u0 = c.U[0]; t0 = c.T; started = true; }
}

// ---- Nullstellen/Pole, Zustandsraum, diskrete Übertragungsfunktion und diskreter Zustandsraum ------------------
/// <summary>K·∏(s − zᵢ)/∏(s − pᵢ); komplexe Paare über die Imaginärteile (wie zpkTf in library.ts)</summary>
internal sealed class ZeroPole : TransferFcn
{
    protected override (double[] Num, double[] Den) Coeffs(Resolved r)
    {
        var num = RootsPoly(V(r, "Nullstellen"), V(r, "Nullstellen_Im")).Select(c => c * r["K"]).ToArray();
        var den = RootsPoly(V(r, "Pole"), V(r, "Pole_Im"));
        if (num.Length > den.Length) throw new Exception("Nullstellen/Pole: mehr Nullstellen als Pole (nicht kausal)");
        return (num, den);
    }
    public static double[] RootsPoly(double[] re, double[] im)
    {
        double[] p = [1];
        for (var i = 0; i < re.Length; i++)
        {
            double m = i < im.Length ? im[i] : 0, r = re[i];
            double[] q = m != 0 ? [1, -2 * r, r * r + m * m] : [1, -r];
            var t = new double[p.Length + q.Length - 1];
            for (var a = 0; a < p.Length; a++) for (var b = 0; b < q.Length; b++) t[a + b] += p[a] * q[b];
            p = t;
        }
        return p;
    }
}
/// <summary>Matrizen eines Zustandsraummodells mit einem Ein- und einem Ausgang; A zeilenweise</summary>
internal readonly record struct SsData(int N, double[] A, double[] B, double[] C, double D, double[] X0)
{
    public static SsData Of(Ctx c)
    {
        double[] a = c.V("A"), b = c.V("B"), cc = c.V("C"), d = c.V("D"), x0 = c.V("Anfangszustand");
        int n = b.Length;
        if (a.Length != n * n) throw new Exception($"A braucht {n}·{n} = {n * n} Werte (zeilenweise), B hat {n}");
        if (cc.Length != n) throw new Exception($"C braucht {n} Werte wie B");
        if (d.Length > 1) throw new Exception("D: ein Wert (ein Ein- und ein Ausgang)");
        if (x0.Length != 0 && x0.Length != n) throw new Exception($"Anfangszustand: {n} Werte oder leer");
        return new(n, a, b, cc, d.Length > 0 ? d[0] : 0, x0.Length > 0 ? x0 : new double[n]);
    }
}
internal sealed class StateSpace : SimBlock
{
    private SsData m;
    public override int States(Resolved r) => r.V.TryGetValue("B", out var b) ? b.Length : 0;
    public override bool Feedthrough(Resolved r) => r.V.TryGetValue("D", out var d) && d.Length > 0 && d[0] != 0;
    public override void Init(Ctx c) { m = SsData.Of(c); m.X0.CopyTo(c.X); }
    public override void Output(Ctx c)
    {
        var x = c.X;
        double y = m.D * c.U[0];
        for (var i = 0; i < m.N; i++) y += m.C[i] * x[i];
        c.Y[0] = y;
    }
    public override void Derivative(Ctx c)
    {
        var x = c.X;
        var dx = c.Dx;
        for (var i = 0; i < m.N; i++)
        {
            double v = m.B[i] * c.U[0];
            for (var j = 0; j < m.N; j++) v += m.A[i * m.N + j] * x[j];
            dx[i] = v;
        }
    }
}
/// <summary>Diskrete Blöcke mit Zustandsvektor: im Abtastzeitpunkt rechnen und den neuen Zustand vormerken, in Update übernehmen, dazwischen halten</summary>
internal abstract class DiscreteVector : SimBlock
{
    protected double[] X = [], Next = [];
    private bool pending;
    private double y;
    public override void Output(Ctx c)
    {
        if (c.Major && Js.Hit(c.T, c.P("Abtastzeit"))) { y = Step(c.U[0]); pending = true; }
        c.Y[0] = y;
    }
    public override void Update(Ctx c)
    {
        if (pending && Js.Hit(c.T, c.P("Abtastzeit"))) { (X, Next) = (Next, X); pending = false; }
    }
    protected void Reset(int n, double[]? x0 = null) { X = x0 != null ? (double[])x0.Clone() : new double[n]; Next = new double[n]; pending = false; y = 0; }
    /// <summary>Ausgang aus X und u, neuer Zustand nach Next</summary>
    protected abstract double Step(double u);
    protected static void CheckTs(Ctx c) { if (!(c.P("Abtastzeit") > 0)) throw new Exception("Die Abtastzeit muss größer als 0 sein"); }
}
/// <summary>Zähler/Nenner in z (absteigend), Direktform II transponiert</summary>
internal sealed class DiscreteTransferFcn : DiscreteVector
{
    private Tf tf = new(0, [1], [0]);
    public override bool Feedthrough(Resolved r) { try { return Tf.Of(r.V["Zaehler"], r.V["Nenner"]).B[0] != 0; } catch { return true; } }
    public override void Init(Ctx c) { CheckTs(c); tf = Tf.Of(c.V("Zaehler"), c.V("Nenner")); Reset(tf.N); }
    protected override double Step(double u)
    {
        var (n, a, b) = tf;
        double y = b[0] * u + (n > 0 ? X[0] : 0);
        for (var i = 0; i < n; i++) Next[i] = (i + 1 < n ? X[i + 1] : 0) + b[i + 1] * u - a[i + 1] * y;
        return y;
    }
}
internal sealed class DiscreteStateSpace : DiscreteVector
{
    private SsData m;
    public override bool Feedthrough(Resolved r) => r.V.TryGetValue("D", out var d) && d.Length > 0 && d[0] != 0;
    public override void Init(Ctx c) { CheckTs(c); m = SsData.Of(c); Reset(m.N, m.X0); }
    protected override double Step(double u)
    {
        double y = m.D * u;
        for (var i = 0; i < m.N; i++) y += m.C[i] * X[i];
        for (var i = 0; i < m.N; i++)
        {
            double v = m.B[i] * u;
            for (var j = 0; j < m.N; j++) v += m.A[i * m.N + j] * X[j];
            Next[i] = v;
        }
        return y;
    }
}
/// <summary>
/// Online-Identifikation eines ARX-Modells A(q)·y = B(q)·u + e mit rekursiven kleinsten Quadraten (RLS, Vergessensfaktor λ),
/// wie recursiveARX bzw. der Block „Recursive Polynomial Model Estimator“. Eingänge u, y; Ausgänge θ = [a1 … ana, b1 … bnb]
/// (Vektor) und der Vorhersagefehler e = y − ŷ, beide zum Abtastschritt gehalten. Gleiche Rechnung wie RecursiveArx in der Skript-API.
/// </summary>
internal sealed class RecursiveArxBlock : SimBlock
{
    private int na, nb, nk, n;
    private double[] theta = [], p = [], yHist = [], uHist = [];
    private double[] thetaN = [], pN = [], yN = [], uN = [];
    private double e, eN;
    private bool pending;
    private static int Int(Resolved r, string k) => (int)Simulator.JsRound(r[k]);
    public override int Inputs(Resolved r) => 2;
    public override int Outputs(Resolved r) => 2;
    public override int[] Widths(Resolved r, int[] inputs)
    {
        if (inputs.Any(w => w != 1)) throw new ArgumentException("Online-Identifikation: u und y müssen Skalare sein");
        return [Math.Max(1, Int(r, "na") + Int(r, "nb")), 1];
    }
    public override void Init(Ctx c)
    {
        na = Int(c.R, "na"); nb = Int(c.R, "nb"); nk = Int(c.R, "nk"); n = na + nb;
        if (na < 0 || na > 10 || nb < 1 || nb > 10 || nk < 0 || nk > 50) throw new Exception("0 ≤ na ≤ 10, 1 ≤ nb ≤ 10, 0 ≤ nk ≤ 50");
        if (!(c.P("P0") > 0)) throw new Exception("P0 muss größer als 0 sein");
        if (!(c.P("Abtastzeit") > 0)) throw new Exception("Die Abtastzeit muss größer als 0 sein");
        Lambda(c);
        theta = new double[n]; p = new double[n * n]; yHist = new double[na]; uHist = new double[nk + nb];
        var t0 = c.V("Startwerte");
        if (t0.Length > 0 && t0.Length != n) throw new Exception($"Startwerte: {n} Werte (a1 … a{na}, b1 … b{nb}) oder leer");
        t0.CopyTo(theta, 0);
        for (int i = 0; i < n; i++) p[i * n + i] = c.P("P0");
        thetaN = (double[])theta.Clone(); pN = (double[])p.Clone(); yN = (double[])yHist.Clone(); uN = (double[])uHist.Clone();
        e = eN = 0; pending = false;
    }
    private static double Lambda(Ctx c)
    {
        var l = c.P("Vergessensfaktor");
        if (!(l > 0 && l <= 1)) throw new Exception("Vergessensfaktor: 0 < λ ≤ 1");
        return l;
    }
    public override void Output(Ctx c)
    {
        if (c.Major && Js.Hit(c.T, c.P("Abtastzeit")))
        {
            double u = c.U[0], y = c.U[1], lambda = Lambda(c);
            Array.Copy(uHist, 0, uN, 1, uHist.Length - 1);
            if (uN.Length > 0) uN[0] = u;
            var phi = new double[n];
            for (int k = 0; k < na; k++) phi[k] = -yHist[k];
            for (int k = 0; k < nb; k++) phi[na + k] = uN[nk + k];
            double yh = 0; for (int k = 0; k < n; k++) yh += phi[k] * theta[k];
            eN = y - yh;
            var pphi = new double[n];
            for (int a = 0; a < n; a++) { double s = 0; for (int b = 0; b < n; b++) s += p[a * n + b] * phi[b]; pphi[a] = s; }
            double den = lambda; for (int a = 0; a < n; a++) den += phi[a] * pphi[a];
            for (int a = 0; a < n; a++)
            {
                thetaN[a] = theta[a] + pphi[a] / den * eN;
                for (int b = 0; b < n; b++) pN[a * n + b] = (p[a * n + b] - pphi[a] * pphi[b] / den) / lambda;
            }
            if (na > 0) { Array.Copy(yHist, 0, yN, 1, na - 1); yN[0] = y; }
            pending = true;
        }
        if (pending) { Array.Copy(thetaN, c.Y, n); c.Y[n] = eN; }
        else { Array.Copy(theta, c.Y, n); c.Y[n] = e; }
    }
    public override void Update(Ctx c)
    {
        if (!pending) return;
        (theta, thetaN) = (thetaN, theta); (p, pN) = (pN, p); (yHist, yN) = (yN, yHist); (uHist, uN) = (uN, uHist);
        Array.Copy(theta, thetaN, n); Array.Copy(yHist, yN, na); Array.Copy(uHist, uN, uHist.Length);
        e = eN; pending = false;
    }
}
/// <summary>Strecke für Beobachter und Kalman-Filter: A (n·n zeilenweise), B, C (je n), D (eine Zahl), wie der Block Zustandsraum</summary>
internal readonly record struct ObsData(int N, double[] A, double[] B, double[] C, double D, double[] X0)
{
    public static ObsData Of(Ctx c, string x0Name = "Anfangszustand")
    {
        double[] a = c.V("A"), b = c.V("B"), cc = c.V("C"), d = c.V("D"), x0 = c.V(x0Name);
        int n = b.Length;
        if (n == 0) throw new Exception("B: mindestens ein Wert (Zahl der Zustände)");
        if (a.Length != n * n) throw new Exception($"A braucht {n}·{n} = {n * n} Werte (zeilenweise), B hat {n}");
        if (cc.Length != n) throw new Exception($"C braucht {n} Werte wie B");
        if (d.Length > 1) throw new Exception("D: ein Wert (ein Eingang u, eine Messung y)");
        if (x0.Length != 0 && x0.Length != n) throw new Exception($"{x0Name}: {n} Werte oder leer");
        return new(n, a, b, cc, d.Length > 0 ? d[0] : 0, x0.Length > 0 ? x0 : new double[n]);
    }
    public static int States(Resolved r) => r.V.TryGetValue("B", out var b) ? b.Length : 0;
}

/// <summary>
/// Luenberger-Beobachter x̂' = A·x̂ + B·u + L·(y − C·x̂ − D·u) für eine Strecke mit einem Eingang u und einer Messung y
/// (wie estim bzw. der Block „State Estimator“). Eingänge u, y; Ausgang x̂ als Vektor.
/// </summary>
internal sealed class LuenbergerObserver : SimBlock
{
    private ObsData m;
    private double[] l = [];
    public override int Inputs(Resolved r) => 2;
    public override int States(Resolved r) => ObsData.States(r);
    public override bool Feedthrough(Resolved r) => false;
    public override int[] Widths(Resolved r, int[] inputs)
    {
        if (inputs.Any(w => w != 1)) throw new ArgumentException("Beobachter: u und y müssen Skalare sein");
        return [Math.Max(1, ObsData.States(r))];
    }
    public override void Init(Ctx c)
    {
        m = ObsData.Of(c);
        l = c.V("L");
        if (l.Length != m.N) throw new Exception($"L braucht {m.N} Werte (einen je Zustand), z. B. aus Place(A', C', Pole)'");
        m.X0.CopyTo(c.X);
    }
    public override void Output(Ctx c) => c.X.CopyTo(c.Y);
    public override void Derivative(Ctx c)
    {
        var x = c.X; var dx = c.Dx;
        double u = c.U[0], e = c.U[1] - m.D * u;
        for (int j = 0; j < m.N; j++) e -= m.C[j] * x[j];
        for (int i = 0; i < m.N; i++)
        {
            double v = m.B[i] * u + l[i] * e;
            for (int j = 0; j < m.N; j++) v += m.A[i * m.N + j] * x[j];
            dx[i] = v;
        }
    }
}

/// <summary>
/// Zeitdiskretes Kalman-Filter für x[k+1] = A·x + B·u + w, y = C·x + D·u + v (wie der Block „Kalman Filter“ mit
/// „aktueller Messung“): je Abtastschritt Korrektur x̂[k|k] = x̂[k|k−1] + M·(y − C·x̂[k|k−1] − D·u), dann Vorhersage.
/// Zeitvariant rechnet P mit (Anfang P0), stationär nimmt es die Verstärkung aus der Riccati-Gleichung (Grenzwert der Iteration).
/// Eingänge u, y; Ausgänge x̂[k|k] (Vektor) und ŷ = C·x̂[k|k] + D·u.
/// </summary>
internal sealed class KalmanFilterBlock : SimBlock
{
    private ObsData m;
    private double[] q = [], p = [], pN = [], x = [], xN = [], xOut = [], mGain = [];
    private double r, yHat;
    private bool stationary, pending;
    public override int Inputs(Resolved r) => 2;
    public override int Outputs(Resolved r) => 2;
    public override int[] Widths(Resolved r, int[] inputs)
    {
        if (inputs.Any(w => w != 1)) throw new ArgumentException("Kalman-Filter: u und y müssen Skalare sein");
        return [Math.Max(1, ObsData.States(r)), 1];
    }
    private static double[] Square(double[] v, int n, string name, double fallback)
    {
        if (v.Length == 0) v = [fallback];
        if (v.Length == 1) { var s = new double[n * n]; for (int i = 0; i < n; i++) s[i * n + i] = v[0]; return s; }
        if (v.Length != n * n) throw new Exception($"{name}: eine Zahl (mal Einheitsmatrix) oder {n}·{n} Werte zeilenweise");
        return (double[])v.Clone();
    }
    public override void Init(Ctx c)
    {
        if (!(c.P("Abtastzeit") > 0)) throw new Exception("Die Abtastzeit muss größer als 0 sein");
        m = ObsData.Of(c, "x0");
        int n = m.N;
        q = Square(c.V("Q"), n, "Q", 1);
        r = c.P("R");
        if (!(r > 0)) throw new Exception("R (Varianz des Messrauschens) muss größer als 0 sein");
        p = Square(c.V("P0"), n, "P0", 1); pN = new double[n * n];
        x = (double[])m.X0.Clone(); xN = new double[n]; xOut = (double[])x.Clone(); mGain = new double[n];
        stationary = c.P("Form") == 1;
        if (stationary)
        {
            // Riccati-Iteration bis zum Grenzwert: P ← A·(P − P·C'·C·P/(C·P·C' + R))·A' + Q
            for (int it = 0; it < 100000; it++)
            {
                Gain();
                double change = 0;
                for (int i = 0; i < n * n; i++) { change = Math.Max(change, Math.Abs(pN[i] - p[i])); p[i] = pN[i]; }
                if (change <= 1e-13 * (1 + p.Max(Math.Abs))) break;
                if (it == 99999 || p.Any(v => !double.IsFinite(v))) throw new Exception("Kalman-Filter: Die Riccati-Iteration konvergiert nicht (ist (A, C) beobachtbar?)");
            }
            Gain();
        }
        yHat = 0; pending = false;
    }
    /// <summary>M = P·C'/(C·P·C' + R) aus p, und die Kovarianz nach einem Schritt nach pN</summary>
    private void Gain()
    {
        int n = m.N;
        var pc = new double[n];
        for (int i = 0; i < n; i++) { double s = 0; for (int j = 0; j < n; j++) s += p[i * n + j] * m.C[j]; pc[i] = s; }
        double cpc = r; for (int i = 0; i < n; i++) cpc += m.C[i] * pc[i];
        for (int i = 0; i < n; i++) mGain[i] = pc[i] / cpc;
        // Z = P − M·C·P, dann P⁺ = A·Z·A' + Q
        var z = new double[n * n];
        for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) z[i * n + j] = p[i * n + j] - mGain[i] * pc[j];
        for (int i = 0; i < n; i++)
            for (int j = 0; j < n; j++)
            {
                double s = q[i * n + j];
                for (int a = 0; a < n; a++) { double az = 0; for (int b = 0; b < n; b++) az += z[a * n + b] * m.A[j * n + b]; s += m.A[i * n + a] * az; }
                pN[i * n + j] = s;
            }
    }
    public override void Output(Ctx c)
    {
        int n = m.N;
        if (c.Major && Js.Hit(c.T, c.P("Abtastzeit")))
        {
            if (!stationary) Gain();
            double u = c.U[0], e = c.U[1] - m.D * u;
            for (int j = 0; j < n; j++) e -= m.C[j] * x[j];
            for (int i = 0; i < n; i++) xOut[i] = x[i] + mGain[i] * e;
            yHat = m.D * u; for (int j = 0; j < n; j++) yHat += m.C[j] * xOut[j];
            for (int i = 0; i < n; i++) { double v = m.B[i] * u; for (int j = 0; j < n; j++) v += m.A[i * n + j] * xOut[j]; xN[i] = v; }
            pending = true;
        }
        Array.Copy(xOut, c.Y, n);
        c.Y[n] = yHat;
    }
    public override void Update(Ctx c)
    {
        if (!pending) return;
        (x, xN) = (xN, x);
        if (!stationary) (p, pN) = (pN, p);
        pending = false;
    }
}

/// <summary>
/// MPC-Regler (wie der Block „MPC Controller“): Eingänge Messung y und Sollwert r, Ausgang Stellgröße u. Streckenmodell als
/// Übertragungsfunktion in s (mit Halteglied diskretisiert) oder in z; Rechenkern MatPerfekt.Numerics.MpcCore wie Mpc im Skript.
/// </summary>
internal sealed class MpcBlock : SimBlock
{
    private MatPerfekt.Numerics.MpcCore core = null!; // in Init gesetzt
    private double u, lastHit = double.NaN;
    public override int Inputs(Resolved r) => 2;
    public override int Outputs(Resolved r) => 1;
    public override bool Feedthrough(Resolved r) => true;
    private static double Limit(Ctx c, string name, double none)
    {
        var v = c.V(name);
        if (v.Length > 1) throw new Exception($"{name}: eine Zahl oder leer (keine Grenze)");
        return v.Length == 0 || double.IsNaN(v[0]) ? none : v[0];
    }
    public override void Init(Ctx c)
    {
        double ts = c.P("Abtastzeit");
        if (!(ts > 0)) throw new Exception("Die Abtastzeit muss größer als 0 sein");
        var (a, b, cc) = MatPerfekt.Numerics.MpcCore.FromTransferFunction(c.V("Zaehler"), c.V("Nenner"), ts, c.P("Modell") == 0);
        core = new MatPerfekt.Numerics.MpcCore(a, b, cc, ts, (int)Math.Round(c.P("p")), (int)Math.Round(c.P("m")))
        {
            WeightY = c.P("GewichtY"), WeightDu = c.P("GewichtDu"), WeightU = c.P("GewichtU"),
            UMin = Limit(c, "UMin", double.NegativeInfinity), UMax = Limit(c, "UMax", double.PositiveInfinity),
            DuMin = Limit(c, "DuMin", double.NegativeInfinity), DuMax = Limit(c, "DuMax", double.PositiveInfinity),
            YMin = Limit(c, "YMin", double.NegativeInfinity), YMax = Limit(c, "YMax", double.PositiveInfinity),
        };
        if (core.WeightY < 0 || core.WeightDu < 0 || core.WeightU < 0) throw new Exception("Gewichte müssen ≥ 0 sein");
        if (core.UMin > core.UMax || core.DuMin > core.DuMax || core.YMin > core.YMax) throw new Exception("Untere Grenze größer als obere");
        u = 0; lastHit = double.NaN;
    }
    public override void Output(Ctx c)
    {
        // Move verändert die Schätzung: je Abtastzeitpunkt genau einmal
        if (c.Major && Js.Hit(c.T, c.P("Abtastzeit")) && c.T != lastHit) { u = core.Move(c.U[0], c.U[1]); lastHit = c.T; }
        c.Y[0] = u;
    }
}
