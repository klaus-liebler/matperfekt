using System.Reflection;

namespace MatPerfekt.Compiler;

/// <summary>Reflektierte Beschreibung eines Benutzerblocks. Arbeitet über Attributnamen, weil die API in jeder Kompilierung neu entsteht.</summary>
public sealed class BlockType
{
    public required Type ClrType { get; init; }
    public required BlockInfo Info { get; init; }
    public required FieldInfo[] Inputs { get; init; }
    public required FieldInfo[] Outputs { get; init; }
    public required FieldInfo[] Params { get; init; }
    public required FieldInfo[] States { get; init; }
    public required FieldInfo[] Derivatives { get; init; }

    public static BlockType FromType(Type t)
    {
        var attr = t.GetCustomAttributesData().FirstOrDefault(a => a.AttributeType.Name == "BlockAttribute")
            ?? throw new BlockDefinitionException($"Klasse {t.Name} erbt von Block, hat aber kein [Block(\"Name\")]-Attribut.");
        var name = (string)attr.ConstructorArguments[0].Value!;
        string Named(string n, string fallback) => attr.NamedArguments.FirstOrDefault(a => a.MemberName == n).TypedValue.Value as string ?? fallback;
        var feedthrough = attr.NamedArguments.FirstOrDefault(a => a.MemberName == "DirectFeedthrough").TypedValue.Value as bool? ?? true;

        var fields = t.GetFields(BindingFlags.Public | BindingFlags.Instance).OrderBy(f => f.MetadataToken).ToArray();
        FieldInfo[] With(string attrName) => fields.Where(f => f.CustomAttributes.Any(a => a.AttributeType.Name == attrName)).ToArray();
        var inputs = With("InputAttribute");
        var outputs = With("OutputAttribute");
        var pars = With("ParamAttribute");
        var states = With("StateAttribute");
        var derivs = With("DerivativeAttribute");

        foreach (var f in inputs.Concat(outputs).Concat(pars).Concat(states).Concat(derivs))
            if (f.FieldType != typeof(double))
                throw new BlockDefinitionException($"{t.Name}.{f.Name}: Ports, Parameter und Zustände müssen vom Typ double sein.");
        if (states.Length != derivs.Length)
            throw new BlockDefinitionException($"{t.Name}: {states.Length} [State]-Felder, aber {derivs.Length} [Derivative]-Felder.");
        if (t.GetConstructor(Type.EmptyTypes) == null)
            throw new BlockDefinitionException($"{t.Name}: braucht einen öffentlichen parameterlosen Konstruktor.");

        var proto = Activator.CreateInstance(t)!;
        var paramInfos = pars.Select(f =>
        {
            var tunable = f.GetCustomAttributesData().First(a => a.AttributeType.Name == "ParamAttribute")
                .NamedArguments.FirstOrDefault(a => a.MemberName == "Tunable").TypedValue.Value as bool? ?? false;
            return new ParamInfo(f.Name, (double)f.GetValue(proto)!, tunable);
        }).ToArray();

        return new BlockType
        {
            ClrType = t,
            Info = new BlockInfo(t.FullName!, name, Named("Category", "Benutzer"), feedthrough,
                inputs.Select(f => f.Name).ToArray(), outputs.Select(f => f.Name).ToArray(), paramInfos, states.Length),
            Inputs = inputs, Outputs = outputs, Params = pars, States = states, Derivatives = derivs,
        };
    }
}

/// <summary>Eine Instanz eines Benutzerblocks im Diagramm.</summary>
public sealed class BlockInstance
{
    private readonly BlockType type;
    private readonly object obj;
    private readonly Action<double> output, derivative;
    private readonly Action init;

    public BlockInstance(BlockType type)
    {
        this.type = type;
        obj = Activator.CreateInstance(type.ClrType)!;
        output = Bind<Action<double>>("Output", typeof(double));
        derivative = Bind<Action<double>>("Derivative", typeof(double));
        init = Bind<Action>("Init");
    }

    private T Bind<T>(string name, params Type[] args) where T : Delegate
    {
        var m = type.ClrType.GetMethod(name, BindingFlags.Public | BindingFlags.Instance, args)
            ?? throw new MissingMethodException(type.ClrType.Name, name);
        return (T)Delegate.CreateDelegate(typeof(T), obj, m);
    }

    public BlockType Type => type;

    public void SetParam(string name, double value)
    {
        var f = type.Params.FirstOrDefault(p => p.Name == name)
            ?? throw new ArgumentException($"Unbekannter Parameter {name}");
        f.SetValue(obj, value);
    }

    /// <summary>Ruft Init() auf und liefert die Anfangszustände.</summary>
    public double[] Init()
    {
        init();
        return type.States.Select(f => (double)f.GetValue(obj)!).ToArray();
    }

    public double[] Output(double t, double[] u, double[] x)
    {
        Load(u, x);
        output(t);
        return Read(type.Outputs);
    }

    public double[] Derivative(double t, double[] u, double[] x)
    {
        Load(u, x);
        derivative(t);
        return Read(type.Derivatives);
    }

    private void Load(double[] u, double[] x)
    {
        for (var i = 0; i < type.Inputs.Length; i++) type.Inputs[i].SetValue(obj, i < u.Length ? u[i] : 0.0);
        for (var i = 0; i < type.States.Length; i++) type.States[i].SetValue(obj, i < x.Length ? x[i] : 0.0);
    }

    private double[] Read(FieldInfo[] fs)
    {
        var r = new double[fs.Length];
        for (var i = 0; i < fs.Length; i++) r[i] = (double)fs[i].GetValue(obj)!;
        return r;
    }
}
