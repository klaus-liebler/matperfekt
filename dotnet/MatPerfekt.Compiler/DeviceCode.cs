using System.Reflection;
using Op = MatPerfekt.Compiler.DeviceCode.Op;

namespace MatPerfekt.Compiler;

/// <summary>
/// Übersetzt einen C#-Block in Bytecode für den Interpreter auf dem Gerät (firmware/common/mp_vm.c, Format in mp_vm.h).
/// Grundlage sind die IL-Befehle von Init, Output und Derivative. Erlaubt ist Rechnen mit Zahlen und Wahrheitswerten:
/// Felder, lokale Variablen, Verzweigungen, Schleifen, switch und die Funktionen aus Math. Auf dem Gerät ist alles float.
/// </summary>
public static class DeviceCode
{
    public const int MaxInputs = 3, MaxSlots = 255, MaxStack = 32, MaxCode = 8192;

    /// <summary>Programm oder Fehlermeldung, warum der Block nicht auf dem Gerät laufen kann.</summary>
    public static (byte[]? Program, string? Error) Translate(BlockType bt)
    {
        try { return (new Translator(bt).Run(), null); }
        catch (DeviceCodeException e) { return (null, e.Message); }
    }

    // Befehle und Funktionen: dieselbe Reihenfolge wie in mp_vm.c
    internal enum Op : byte
    {
        End, Push, Ld, St, T, Add, Sub, Mul, Div, Rem, Neg, IDiv, Ceq, Cgt, CgtUn, Clt, CltUn,
        Jmp, Jz, Jnz, Dup, Pop, Trunc, And, Or, Xor, Not, Switch, Call,
    }

    internal static readonly string[] Functions =
    [
        "Sin/1", "Cos/1", "Tan/1", "Asin/1", "Acos/1", "Atan/1", "Atan2/2", "Sinh/1", "Cosh/1", "Tanh/1", "Exp/1", "Log/1",
        "Log10/1", "Log2/1", "Sqrt/1", "Cbrt/1", "Pow/2", "Abs/1", "Sign/1", "Min/2", "Max/2", "Floor/1", "Ceiling/1",
        "Round/1", "Truncate/1", "Clamp/3", "IsNaN/1", "IsInfinity/1", "IsFinite/1", "Log/2", "CopySign/2", "FusedMultiplyAdd/3",
    ];
}

public sealed class DeviceCodeException(string message) : Exception(message);

internal sealed class Translator(BlockType bt)
{
    private enum K { I, F, This }   // Typ eines Stapelplatzes: ganze Zahl/Wahrheitswert, Gleitkomma, das Blockobjekt
    private record struct Ins(int Offset, int Code, long Arg, double Real, int[]? Targets, int Next);

    /// <summary>Eine Methode beim Übersetzen: Init/Output/Derivative oder eine eigene Methode, die an der Aufrufstelle eingesetzt wird.</summary>
    private sealed class Frame
    {
        public required MethodInfo Method;
        public required K[] Locals;
        public required int LocalBase;
        /// <summary>Argumente der eingesetzten Methode (ohne this) ab ArgBase</summary>
        public K[] Args = [];
        public int ArgBase;
        /// <summary>Init, Output oder Derivative: Argument 1 ist t, ret beendet den Aufruf</summary>
        public bool Top;
        public int End => LocalBase + Locals.Length;
    }
    private readonly HashSet<MethodInfo> active = new();

    private readonly Dictionary<int, int> slots = new();   // Metadaten-Token des Felds → Platz
    private readonly List<float> initial = new();
    private readonly List<byte> code = new();
    private int fieldSlots, slotCount;
    private string method = "";

    private static DeviceCodeException Fail(string m) => new(m);

    public byte[] Run()
    {
        if (bt.Inputs.Length > DeviceCode.MaxInputs) throw Fail($"Auf dem Gerät höchstens {DeviceCode.MaxInputs} Eingänge");
        if (bt.Outputs.Length > 1) throw Fail("Auf dem Gerät höchstens ein Ausgang");
        var t = bt.ClrType;
        var proto = Activator.CreateInstance(t)!;
        void Add(FieldInfo f)
        {
            slots[f.MetadataToken] = initial.Count;
            initial.Add((float)Convert.ToDouble(f.GetValue(proto)));
        }
        foreach (var f in bt.Inputs.Concat(bt.Params).Concat(bt.States).Concat(bt.Derivatives).Concat(bt.Outputs)) Add(f);
        for (var c = t; c != null && c.FullName != "MatPerfekt.Blocks.Block"; c = c.BaseType)
            foreach (var f in c.GetFields(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly).OrderBy(f => f.MetadataToken))
                if (!slots.ContainsKey(f.MetadataToken) && Numeric(f.FieldType)) Add(f);
        fieldSlots = slotCount = initial.Count;

        var entries = new[] { Method("Init"), Method("Output", typeof(double)), Method("Derivative", typeof(double)) };
        if (slotCount > DeviceCode.MaxSlots) throw Fail($"Zu viele Felder und Variablen für das Gerät (höchstens {DeviceCode.MaxSlots})");
        if (code.Count > DeviceCode.MaxCode) throw Fail("Zu viel Code für das Gerät");

        var p = new List<byte> { 1, (byte)bt.Inputs.Length, (byte)bt.Params.Length, (byte)bt.States.Length, (byte)slotCount,
            (byte)(bt.Outputs.Length == 1 ? slots[bt.Outputs[0].MetadataToken] : 255) };
        foreach (var e in entries) { p.Add((byte)e); p.Add((byte)(e >> 8)); }
        for (var i = 0; i < slotCount; i++) p.AddRange(BitConverter.GetBytes(i < initial.Count ? initial[i] : 0f));
        p.AddRange(code);
        return p.ToArray();
    }

    private static bool Numeric(Type t) =>
        t == typeof(double) || t == typeof(float) || t == typeof(int) || t == typeof(long) || t == typeof(bool) ||
        t == typeof(short) || t == typeof(byte) || t == typeof(sbyte) || t == typeof(ushort) || t == typeof(uint);
    private static K KindOf(Type t) => t == typeof(double) || t == typeof(float) ? K.F : K.I;
    private static string Name(Type t) => t.IsArray ? "Arrays" : t == typeof(string) ? "Zeichenketten" : t.Name;

    /// <summary>Übersetzt die Methode, wenn der Block sie überschreibt; Ergebnis: Einsprung oder 0xFFFF</summary>
    private int Method(string name, params Type[] args)
    {
        var m = bt.ClrType.GetMethod(name, BindingFlags.Public | BindingFlags.Instance, args);
        if (m == null || m.DeclaringType?.FullName == "MatPerfekt.Blocks.Block") return 0xFFFF;
        var entry = code.Count;
        Translate(m, fieldSlots, f => f.Top = true);
        return entry;
    }

    /// <summary>Übersetzt den Rumpf von m; seine lokalen Variablen liegen ab Platz first.</summary>
    private void Translate(MethodInfo m, int first, Action<Frame> setup)
    {
        var outer = method;
        method = m.Name;
        if (!active.Add(m)) throw Fail($"{m.Name}(): Rekursive Methoden gehen auf dem Gerät nicht");
        var body = m.GetMethodBody() ?? throw Fail($"{method}(): kein IL-Code");
        if (body.ExceptionHandlingClauses.Count > 0) throw Fail($"{method}(): try, catch, finally und using gehen auf dem Gerät nicht");
        var locals = body.LocalVariables.OrderBy(l => l.LocalIndex).ToArray();
        foreach (var l in locals)
            if (!Numeric(l.LocalType)) throw Fail($"{method}(): Variablen vom Typ {Name(l.LocalType)} gehen auf dem Gerät nicht, nur Zahlen und bool");
        var frame = new Frame { Method = m, Locals = locals.Select(l => KindOf(l.LocalType)).ToArray(), LocalBase = first };
        setup(frame);
        slotCount = Math.Max(slotCount, frame.End);
        Emit(Decode(body.GetILAsByteArray()!), frame);
        active.Remove(m);
        method = outer;
    }

    // ---- IL lesen ------------------------------------------------------------------------
    private const int Prefix = 0xFE00;

    private List<Ins> Decode(byte[] il)
    {
        var list = new List<Ins>();
        for (var pc = 0; pc < il.Length;)
        {
            var start = pc;
            int op = il[pc++];
            if (op == 0xFE) op = Prefix | il[pc++];
            long arg = 0; double real = 0; int[]? targets = null;
            int I8() => (sbyte)il[pc++];
            int I32() { var v = BitConverter.ToInt32(il, pc); pc += 4; return v; }
            switch (op)
            {
                case 0x0E: case 0x10: case 0x11: case 0x13: case 0x1F: arg = op == 0x1F ? I8() : il[pc++]; break;   // ldarg.s starg.s ldloc.s stloc.s ldc.i4.s
                case Prefix | 0x09: case Prefix | 0x0B: case Prefix | 0x0C: case Prefix | 0x0E: arg = BitConverter.ToUInt16(il, pc); pc += 2; break;
                case 0x20: arg = I32(); break;
                case 0x21: arg = BitConverter.ToInt64(il, pc); pc += 8; break;
                case 0x22: real = BitConverter.ToSingle(il, pc); pc += 4; break;
                case 0x23: real = BitConverter.ToDouble(il, pc); pc += 8; break;
                case 0x28: case 0x6F: case 0x7B: case 0x7D: case 0x7E: arg = I32(); break;   // call callvirt ldfld stfld ldsfld
                case >= 0x2B and <= 0x37: arg = I8(); arg += pc; break;
                case >= 0x38 and <= 0x44: arg = I32(); arg += pc; break;
                case 0x45:
                    {
                        var n = I32();
                        var rel = new int[n];
                        for (var i = 0; i < n; i++) rel[i] = I32();
                        targets = rel.Select(r => r + pc).ToArray();
                        break;
                    }
                case 0x00: case >= 0x02 and <= 0x0D: case >= 0x15 and <= 0x1E: case 0x25: case 0x26: case 0x2A:
                case >= 0x58 and <= 0x61: case 0x65: case 0x66: case >= 0x67 and <= 0x6E: case 0x76:
                case 0xD1: case 0xD2: case 0xD3: case 0xE0:
                case Prefix | 0x01: case Prefix | 0x02: case Prefix | 0x03: case Prefix | 0x04: case Prefix | 0x05:
                    break;
                default: throw Fail($"{method}(): {Unsupported(op)} gehen auf dem Gerät nicht");
            }
            list.Add(new Ins(start, op, arg, real, targets, pc));
        }
        return list;
    }

    private static string Unsupported(int op) => op switch
    {
        0x72 => "Zeichenketten",
        0x73 => "Objekte (new)",
        0x8D or >= 0x8E and <= 0xA5 => "Arrays",
        0x7A => "Ausnahmen (throw)",
        0x8C or 0x79 or 0xA5 => "Boxing",
        0x62 or 0x63 or 0x64 => "Bitverschiebungen",
        0x80 => "Statische Felder ändern",
        0x0F or 0x12 or 0x7C or Prefix | 0x0A or Prefix | 0x0D => "Verweise (ref, out, Methoden an Strukturen)",
        _ => $"IL-Befehl 0x{op:X2}",
    };

    // ---- Übersetzen ---------------------------------------------------------------------
    /// <summary>
    /// Erst die Typen auf dem Stapel vor jedem Befehl bestimmen (durch alle Sprünge), dann in IL-Reihenfolge ausgeben.
    /// Das Blockobjekt (ldarg.0) kommt nie auf den Stapel des Geräts: ldfld/stfld werden zu LD/ST mit dem Platz des Felds.
    /// </summary>
    private void Emit(List<Ins> ins, Frame f)
    {
        var index = ins.Select((x, i) => (x.Offset, i)).ToDictionary(p => p.Offset, p => p.i);
        var at = new Dictionary<int, K[]>();
        var work = new Stack<int>();
        void Reach(int offset, List<K> stack)
        {
            if (!index.ContainsKey(offset)) throw Fail($"{method}(): Sprung ins Leere");
            if (at.TryGetValue(offset, out var known))
            {
                if (!known.SequenceEqual(stack)) throw Fail($"{method}(): Stapel passt an einem Sprungziel nicht");
                return;
            }
            at[offset] = stack.ToArray();
            work.Push(offset);
        }
        var depth = 0;
        Reach(0, []);
        while (work.Count > 0)
        {
            var x = ins[index[work.Pop()]];
            var stack = at[x.Offset].ToList();
            var next = Step(x, stack, f, null);
            depth = Math.Max(depth, stack.Count(k => k != K.This));
            foreach (var o in next) Reach(o, stack);
        }
        if (depth > DeviceCode.MaxStack - 4) throw Fail($"{method}(): Ausdruck zu verschachtelt für das Gerät");

        var start = code.Count;
        var pos = new Dictionary<int, int>();
        const int Return = -1;   // Sprungziel hinter der eingesetzten Methode
        var patches = new List<(int At, int Target)>();
        foreach (var x in ins)
        {
            pos[x.Offset] = code.Count;
            if (at.TryGetValue(x.Offset, out var s)) Step(x, s.ToList(), f, patches);
        }
        pos[Return] = code.Count;
        foreach (var (p, target) in patches)
        {
            var a = pos[target];
            code[p] = (byte)a; code[p + 1] = (byte)(a >> 8);
        }
        if (code.Count - start > DeviceCode.MaxCode) throw Fail("Zu viel Code für das Gerät");
    }

    private void Put(Op op) => code.Add((byte)op);
    private void Put(Op op, byte arg) { code.Add((byte)op); code.Add(arg); }
    private void PushConst(double v) { Put(Op.Push); code.AddRange(BitConverter.GetBytes((float)v)); }
    private void Jump(Op op, int target, List<(int, int)> patches)
    {
        Put(op);
        patches.Add((code.Count, target));   // Platz für das Ziel
        code.Add(0); code.Add(0);
    }

    /// <summary>Wirkung eines Befehls auf den Stapel; mit patches wird auch ausgegeben. Ergebnis: Nachfolger.</summary>
    private int[] Step(Ins x, List<K> s, Frame frame, List<(int, int)>? patches)
    {
        var emit = patches != null;
        var module = frame.Method.Module;
        var locals = frame.Locals;
        K Pop()
        {
            if (s.Count == 0) throw Fail($"{method}(): Stapel leer");
            var k = s[^1]; s.RemoveAt(s.Count - 1); return k;
        }
        void Value(K k) { if (k == K.This) throw Fail($"{method}(): Das Blockobjekt selbst geht auf dem Gerät nicht als Wert"); }
        K PopValue() { var k = Pop(); Value(k); return k; }
        void Do(Op op) { if (emit) Put(op); }
        void Binary(Op op, bool compare = false)
        {
            var b = PopValue(); var a = PopValue();
            Do(op);
            s.Add(compare || (a == K.I && b == K.I) ? K.I : K.F);
        }
        void Local(int i, bool store)
        {
            if (i >= locals.Length) throw Fail($"{method}(): unbekannte Variable");
            if (store) PopValue(); else s.Add(locals[i]);
            if (emit) Put(store ? Op.St : Op.Ld, (byte)(frame.LocalBase + i));
        }
        void Const(double v, K k) { s.Add(k); if (emit) PushConst(v); }
        int[] Branch(Op op, int target)
        {
            if (emit) Jump(op, target, patches!);
            return op == Op.Jmp ? [target] : [x.Next, target];
        }
        // Vergleich und Sprung: Bedingung ausrechnen, dann bei 1 (Jnz) oder 0 (Jz) springen
        int[] CompareBranch(Op compare, Op jump)
        {
            PopValue(); PopValue();
            Do(compare);
            return Branch(jump, (int)x.Arg);
        }
        FieldInfo Field()
        {
            var f = module.ResolveField((int)x.Arg) ?? throw Fail($"{method}(): unbekanntes Feld");
            if (!slots.ContainsKey(f.MetadataToken) || f.Module != module)
                throw Fail(Numeric(f.FieldType) ? $"{method}(): Feld {f.Name} eines anderen Objekts geht auf dem Gerät nicht"
                    : $"{method}(): Feld {f.Name} vom Typ {Name(f.FieldType)} geht auf dem Gerät nicht, nur Zahlen und bool");
            return f;
        }

        var op = x.Code;
        switch (op)
        {
            case 0x00: break;
            case >= 0x02 and <= 0x05: case 0x0E: case Prefix | 0x09:
                {
                    var n = op is >= 0x02 and <= 0x05 ? op - 0x02 : (int)x.Arg;
                    if (!frame.Method.IsStatic && n-- == 0) s.Add(K.This);
                    else if (frame.Top) { if (n != 0 || method == "Init") throw Fail($"{method}(): unbekanntes Argument"); s.Add(K.F); Do(Op.T); }
                    else if (n < frame.Args.Length) { s.Add(frame.Args[n]); if (emit) Put(Op.Ld, (byte)(frame.ArgBase + n)); }
                    else throw Fail($"{method}(): unbekanntes Argument");
                    break;
                }
            case 0x10: case Prefix | 0x0B:
                {
                    var n = (int)x.Arg - (frame.Method.IsStatic ? 0 : 1);
                    if (frame.Top || n < 0 || n >= frame.Args.Length) throw Fail($"{method}(): Zuweisung an t oder this geht auf dem Gerät nicht");
                    PopValue();
                    if (emit) Put(Op.St, (byte)(frame.ArgBase + n));
                    break;
                }
            case >= 0x06 and <= 0x09: Local(op - 0x06, false); break;
            case >= 0x0A and <= 0x0D: Local(op - 0x0A, true); break;
            case 0x11: case Prefix | 0x0C: Local((int)x.Arg, false); break;
            case 0x13: case Prefix | 0x0E: Local((int)x.Arg, true); break;
            case 0x15: Const(-1, K.I); break;
            case >= 0x16 and <= 0x1E: Const(op - 0x16, K.I); break;
            case 0x1F: case 0x20: case 0x21: Const(x.Arg, K.I); break;
            case 0x22: case 0x23: Const(x.Real, K.F); break;
            case 0x25:
                {
                    var k = Pop(); s.Add(k); s.Add(k);
                    if (k != K.This) Do(Op.Dup);
                    break;
                }
            case 0x26: if (Pop() != K.This) Do(Op.Pop); break;
            case 0x2A:
                if (s.Count != (frame.Method.ReturnType == typeof(void) ? 0 : 1)) throw Fail($"{method}(): Stapel passt nicht am Ende");
                if (frame.Top) Do(Op.End);
                else if (emit) Jump(Op.Jmp, -1, patches!);   // hinter die eingesetzte Methode, ihr Ergebnis bleibt auf dem Stapel
                return [];
            case 0x28: case 0x6F: Call(x, s, frame, patches); break;
            case 0x7B:
                {
                    var f = Field();
                    if (Pop() != K.This) throw Fail($"{method}(): Feld {f.Name} eines anderen Objekts geht auf dem Gerät nicht");
                    s.Add(KindOf(f.FieldType));
                    if (emit) Put(Op.Ld, (byte)slots[f.MetadataToken]);
                    break;
                }
            case 0x7D:
                {
                    var f = Field();
                    PopValue();
                    if (Pop() != K.This) throw Fail($"{method}(): Feld {f.Name} eines anderen Objekts geht auf dem Gerät nicht");
                    if (bt.Params.Any(p => p.MetadataToken == f.MetadataToken)) throw Fail($"{method}(): Parameter {f.Name} ist im Block nur lesbar");
                    if (emit) Put(Op.St, (byte)slots[f.MetadataToken]);
                    break;
                }
            case 0x7E:
                {
                    var f = module.ResolveField((int)x.Arg);
                    if (f == null || !(f.IsLiteral || f.IsInitOnly) || !Numeric(f.FieldType))
                        throw Fail($"{method}(): statische Felder gehen auf dem Gerät nur als Konstante (static readonly, Zahl)");
                    Const(Convert.ToDouble(f.GetValue(null)), KindOf(f.FieldType));
                    break;
                }
            case 0x58: Binary(Op.Add); break;
            case 0x59: Binary(Op.Sub); break;
            case 0x5A: Binary(Op.Mul); break;
            case 0x5B:
                {
                    var b = PopValue(); var a = PopValue();
                    var ints = a == K.I && b == K.I;
                    Do(ints ? Op.IDiv : Op.Div);
                    s.Add(ints ? K.I : K.F);
                    break;
                }
            case 0x5C: PopValue(); PopValue(); Do(Op.IDiv); s.Add(K.I); break;
            case 0x5D: case 0x5E: Binary(Op.Rem); break;
            case 0x5F: Binary(Op.And, true); break;
            case 0x60: Binary(Op.Or, true); break;
            case 0x61: Binary(Op.Xor, true); break;
            case 0x65: s.Add(PopValue()); Do(Op.Neg); break;
            case 0x66: PopValue(); s.Add(K.I); Do(Op.Not); break;
            case 0x6B: case 0x6C: case 0x76: PopValue(); s.Add(K.F); break;   // conv.r4 conv.r8 conv.r.un
            case >= 0x67 and <= 0x6E: case 0xD1: case 0xD2: case 0xD3: case 0xE0:   // in ganze Zahlen
                if (PopValue() == K.F) Do(Op.Trunc);
                s.Add(K.I);
                break;
            case Prefix | 0x01: Binary(Op.Ceq, true); break;
            case Prefix | 0x02: Binary(Op.Cgt, true); break;
            case Prefix | 0x03: Binary(Op.CgtUn, true); break;
            case Prefix | 0x04: Binary(Op.Clt, true); break;
            case Prefix | 0x05: Binary(Op.CltUn, true); break;
            // Sprünge, kurze (0x2B…) und lange Form (0x38…) in derselben Reihenfolge
            case >= 0x2B and <= 0x44:
                {
                    var b = op >= 0x38 ? op - 0x38 : op - 0x2B;
                    return b switch
                    {
                        0 => Branch(Op.Jmp, (int)x.Arg),
                        1 => PopBranch(Op.Jz),
                        2 => PopBranch(Op.Jnz),
                        3 => CompareBranch(Op.Ceq, Op.Jnz),     // beq
                        4 => CompareBranch(Op.CltUn, Op.Jz),    // bge  = !(a < b oder ungeordnet)
                        5 => CompareBranch(Op.Cgt, Op.Jnz),     // bgt
                        6 => CompareBranch(Op.CgtUn, Op.Jz),    // ble
                        7 => CompareBranch(Op.Clt, Op.Jnz),     // blt
                        8 => CompareBranch(Op.Ceq, Op.Jz),      // bne.un
                        9 => CompareBranch(Op.Clt, Op.Jz),      // bge.un
                        10 => CompareBranch(Op.CgtUn, Op.Jnz),  // bgt.un
                        11 => CompareBranch(Op.Cgt, Op.Jz),     // ble.un
                        _ => CompareBranch(Op.CltUn, Op.Jnz),   // blt.un
                    };
                }
            case 0x45:
                {
                    PopValue();
                    var targets = x.Targets!;
                    if (targets.Length > 255) throw Fail($"{method}(): switch mit zu vielen Fällen");
                    if (emit)
                    {
                        Put(Op.Switch, (byte)targets.Length);
                        foreach (var t in targets) { patches!.Add((code.Count, t)); code.Add(0); code.Add(0); }
                    }
                    return [x.Next, .. targets];
                }
            default: throw Fail($"{method}(): {Unsupported(op)} gehen auf dem Gerät nicht");
        }
        return [x.Next];

        int[] PopBranch(Op op)
        {
            var k = Pop();
            if (k == K.This) throw Fail($"{method}(): Das Blockobjekt selbst geht auf dem Gerät nicht als Wert");
            return Branch(op, (int)x.Arg);
        }
    }

    private void Call(Ins x, List<K> s, Frame frame, List<(int, int)>? patches)
    {
        var module = frame.Method.Module;
        var emit = patches != null;
        var m = module.ResolveMethod((int)x.Arg) as MethodInfo;
        var who = m == null ? "Konstruktoren" : $"{m.DeclaringType?.Name}.{m.Name}";
        if (m == null || m.DeclaringType == null) throw Fail($"{method}(): Aufruf von {who} geht auf dem Gerät nicht");
        var ps = m.GetParameters();
        var mathType = m.DeclaringType == typeof(Math) || m.DeclaringType == typeof(MathF) || m.DeclaringType == typeof(double) || m.DeclaringType == typeof(float);
        var f = Array.IndexOf(DeviceCode.Functions, $"{m.Name}/{ps.Length}");
        if (m.DeclaringType.IsAssignableFrom(bt.ClrType) && m.Module == module && m.DeclaringType.FullName != "MatPerfekt.Blocks.Block")
        {
            Inline(m, x, s, frame, patches);
            return;
        }
        if (x.Code != 0x28 || !mathType || !m.IsStatic || f < 0 || !ps.All(p => Numeric(p.ParameterType)) || !Numeric(m.ReturnType))
            throw Fail($"{method}(): {who} geht auf dem Gerät nicht. Erlaubt sind eigene Methoden und Rechenfunktionen aus Math");
        foreach (var _ in ps)
        {
            if (s.Count == 0 || s[^1] == K.This) throw Fail($"{method}(): Stapel passt nicht zum Aufruf von {who}");
            s.RemoveAt(s.Count - 1);
        }
        s.Add(KindOf(m.ReturnType));
        if (emit) Put(Op.Call, (byte)f);
    }

    /// <summary>
    /// Eigene Methode: Die Argumente kommen in eigene Plätze hinter den lokalen Variablen des Aufrufers, dann folgt der Rumpf.
    /// Ein Ergebnis bleibt auf dem Stapel, wie nach einem Aufruf.
    /// </summary>
    private void Inline(MethodInfo m, Ins x, List<K> s, Frame frame, List<(int, int)>? patches)
    {
        if (m.IsAbstract || (x.Code == 0x6F && m.IsVirtual && !m.IsFinal && !m.DeclaringType!.IsSealed))
            throw Fail($"{method}(): {m.Name} ist virtuell. Auf dem Gerät gehen nur Methoden, die nicht überschrieben werden (sealed class)");
        var ps = m.GetParameters();
        foreach (var p in ps)
            if (!Numeric(p.ParameterType) || p.ParameterType.IsByRef) throw Fail($"{m.Name}(): Parameter {p.Name} vom Typ {Name(p.ParameterType)} geht auf dem Gerät nicht, nur Zahlen und bool");
        if (m.ReturnType != typeof(void) && !Numeric(m.ReturnType)) throw Fail($"{m.Name}(): Ergebnis vom Typ {Name(m.ReturnType)} geht auf dem Gerät nicht");
        for (var i = ps.Length - 1; i >= 0; i--)
        {
            if (s.Count == 0 || s[^1] == K.This) throw Fail($"{method}(): Stapel passt nicht zum Aufruf von {m.Name}");
            s.RemoveAt(s.Count - 1);
        }
        if (!m.IsStatic)
        {
            if (s.Count == 0 || s[^1] != K.This) throw Fail($"{method}(): {m.Name} nur am eigenen Block aufrufen");
            s.RemoveAt(s.Count - 1);
        }
        if (m.ReturnType != typeof(void)) s.Add(KindOf(m.ReturnType));
        if (patches == null) return;
        var args = frame.End;
        for (var i = ps.Length - 1; i >= 0; i--) Put(Op.St, (byte)(args + i));
        Translate(m, args + ps.Length, f => { f.Args = ps.Select(p => KindOf(p.ParameterType)).ToArray(); f.ArgBase = args; });
    }
}
