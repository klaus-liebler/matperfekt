using System.Diagnostics;
using System.Reflection;

namespace MatPerfekt.Compiler;

/// <summary>
/// Skript-API laden und vorübersetzte Skripte (Tutorial-Versuche, ScriptRunner.Precompile) ausführen, ohne Roslyn:
/// Diese Klasse benutzt keinen Typ aus Microsoft.CodeAnalysis, damit die Web-App Roslyn (mehrere MB) für Tutorials gar
/// nicht erst laden muss. Bedienung (Interact, Live) läuft für alle Skripte hierüber.
/// </summary>
public static class CompiledScript
{
    public const string ApiAssemblyName = "MatPerfekt.ScriptApi";
    private static Assembly? api;

    internal static byte[] Resource(string name)
    {
        using var s = typeof(CompiledScript).Assembly.GetManifestResourceStream(name) ?? throw new InvalidOperationException($"Ressource {name} fehlt");
        var bytes = new byte[s.Length];
        s.ReadExactly(bytes);
        return bytes;
    }

    /// <summary>Die beim Bauen übersetzte Skript-API (Projekt MatPerfekt.ScriptApi), einmal pro Sitzung geladen.</summary>
    public static Assembly Api
    {
        get
        {
            if (api != null) return api;
            var mathNet = Assembly.Load(Resource("MathNet.Numerics.dll"));
            mathNet.GetType("MathNet.Numerics.Control")!.GetMethod("UseSingleThread")!.Invoke(null, null); // keine Threads im Browser
            var asm = Assembly.Load(Resource(ApiAssemblyName + ".dll"));
            // Skript-Assemblies verweisen per Name auf die API: beim Laden auf die schon geladene umleiten.
            AppDomain.CurrentDomain.AssemblyResolve += (_, e) => new AssemblyName(e.Name).Name switch { ApiAssemblyName => asm, "MathNet.Numerics" => mathNet, _ => null };
            return api = asm;
        }
    }

    private static string? apiVersion;

    /// <summary>
    /// Kennung der Skript-API: Hash über ihre öffentliche Oberfläche (Typen, Signaturen, Konstanten, Vorgabewerte), denn nur
    /// darauf verweist ein vorübersetztes Skript. Nicht die MVID: Die unterscheidet sich zwischen Builds auf verschiedenen
    /// Rechnern oder Pfaden auch bei gleichem Quelltext, dann liefe jeder Versuch unnötig über Roslyn.
    /// </summary>
    public static string ApiVersion => apiVersion ??= Surface(Api);

    internal static string Surface(Assembly asm)
    {
        const BindingFlags all = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly;
        static bool Visible(MemberInfo m) => m switch
        {
            MethodBase b => b.IsPublic || b.IsFamily || b.IsFamilyOrAssembly,
            FieldInfo f => f.IsPublic || f.IsFamily || f.IsFamilyOrAssembly,
            _ => true, // Eigenschaften und Ereignisse: ihre Zugriffsmethoden stehen ohnehin einzeln drin
        };
        static string Param(ParameterInfo p) => p.HasDefaultValue ? $"{p}={p.DefaultValue}" : p.ToString();
        var lines = new List<string>();
        foreach (var t in asm.GetExportedTypes())
        {
            lines.Add($"{t.FullName} : {t.BaseType} {string.Join(",", t.GetInterfaces().Select(i => i.FullName).Order(StringComparer.Ordinal))}");
            foreach (var m in t.GetMembers(all).Where(Visible))
                lines.Add(t.FullName + "::" + m switch
                {
                    MethodBase b => $"{m.MemberType} {m}({string.Join(",", b.GetParameters().Select(Param))})",
                    FieldInfo { IsLiteral: true } f => $"{m} = {f.GetRawConstantValue()}",
                    _ => $"{m.MemberType} {m}",
                });
        }
        lines.Sort(StringComparer.Ordinal);
        var hash = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(string.Join('\n', lines)));
        return new Guid(hash.AsSpan(0, 16)).ToString();
    }

    /// <summary>Neuer Versuch: Bedienelemente und Rückrufe (Interact, Live) des vorigen Skripts vergessen.</summary>
    public static void ResetUi() => Api.GetType("MatPerfekt.Scripting.Ui")!.GetMethod("Reset")!.Invoke(null, null);

    /// <summary>
    /// Bedienung aus der Oberfläche (Regler, Taster, Takt) an Interact/Live des zuletzt gelaufenen Skripts.
    /// Antwort: null oder Fehlermeldung. Ausgaben (Print) gehen wie bei Skripten an host.
    /// </summary>
    public static string? Dispatch(string json, Func<string, string, string> host) =>
        WithHost(host, () => (string?)Api.GetType("MatPerfekt.Scripting.Ui")!.GetMethod("Dispatch")!.Invoke(null, [json]), ex => $"{ex.GetType().Name}: {ex.Message}");

    private static Type CanLink => Api.GetType("MatPerfekt.Scripting.CanLink")!;
    internal static void CanCall(string method, params object[] args) => CanLink.GetMethod(method)!.Invoke(null, args);
    /// <summary>Wartet das Skript auf die CAN-Messung?</summary>
    internal static bool CanWaiting => (bool)CanLink.GetProperty("Waiting")!.GetValue(null)!;
    /// <summary>Wartet es oder hat es Rückrufe angemeldet?</summary>
    internal static bool CanActive => (bool)CanLink.GetProperty("Active")!.GetValue(null)!;
    /// <summary>Zähler der Anfragen und Rückrufe: Hat ein Lauf neue angemeldet?</summary>
    internal static int CanOrders => (int)CanLink.GetProperty("Orders")!.GetValue(null)!;
    /// <summary>Bündel der CAN-Messung an das Skript; Antwort: Fehler eines Rückrufs oder null</summary>
    internal static Exception? CanDispatch(string json, Func<string, string, string> host) =>
        WithHost<Exception?>(host, () => { CanCall("Dispatch", json); return null; }, ex => ex);

    /// <summary>Führt ein vorübersetztes Skript aus: ohne Workspace (Variablen bleiben nicht stehen), mit Zeilenmarken für Fehler.</summary>
    public static ScriptResult Run(byte[] image, Func<string, string, string> host)
    {
        var asm = Assembly.Load(image);
        var hostType = Api.GetType("MatPerfekt.Scripting.Host")!;
        var lineField = hostType.GetField("Line")!;
        lineField.SetValue(null, -1);
        ((System.Collections.IDictionary)hostType.GetField("Profile")!.GetValue(null)!).Clear();
        var workspace = Api.GetType("MatPerfekt.Scripting.Workspace")!;
        var watched = (List<(string Name, Func<object> Get)>)workspace.GetField("Watched")!.GetValue(null)!;
        watched.Clear();
        BeginRun();
        workspace.GetField("Assign")!.SetValue(null, (Action<string, object>)Remember);
        var entry = asm.EntryPoint ?? throw new InvalidOperationException("Skript hat keine Anweisungen");
        var sw = Stopwatch.StartNew();
        try
        {
            return WithHost(host, () =>
            {
                entry.Invoke(null, entry.GetParameters().Length == 0 ? null : [Array.Empty<string>()]);
                return new ScriptResult(true, [], null, -1, 0, sw.Elapsed.TotalMilliseconds);
            }, ex => new ScriptResult(false, [], $"{ex.GetType().Name}: {ex.Message}", (int)lineField.GetValue(null)!, 0, sw.Elapsed.TotalMilliseconds, ex.ToString()));
        }
        finally { Keep(watched); watched.Clear(); }
    }

    // ---- Workspace übergeben (Tutorial → MatPerfekt): Variablen des letzten Laufs mit ihrem aktuellen Wert ----
    // Die Closures der Variablenbeobachtung (ScriptRunner.WatchableVariables) bleiben nach dem Lauf erhalten,
    // so sieht Conserve auch Werte, die Live/Interact seitdem geändert haben.
    private static List<(string Name, Func<object> Get)> kept = [];
    private static readonly List<(string Name, object Value)> assigned = [];

    internal static void BeginRun() { kept = []; assigned.Clear(); }
    internal static void Keep(List<(string Name, Func<object> Get)> watched) => kept = [.. watched];
    /// <summary>Block "To Workspace": Signal unter seinem Namen merken.</summary>
    internal static void Remember(string name, object value) { assigned.RemoveAll(a => a.Name == name); assigned.Add((name, value)); }

    /// <summary>JSON der Variablen des letzten Laufs (Workspace.Conserve): übertragbare mit Wert, die übrigen mit Typ.</summary>
    public static string Conserve()
    {
        var list = new List<(string Name, object Value)>();
        foreach (var (name, get) in kept)
        {
            object value;
            try { value = get(); } catch { continue; }
            list.RemoveAll(v => v.Name == name);
            list.Add((name.StartsWith("__neu_") ? name[6..] : name, value));
        }
        foreach (var a in assigned) { list.RemoveAll(v => v.Name == a.Name); list.Add(a); }
        return (string)Api.GetType("MatPerfekt.Scripting.Workspace")!.GetMethod("Conserve")!.Invoke(null, [list])!;
    }

    /// <summary>Host, Ausgabe und Zahlenformat (0.5 statt 0,5, wie in MATLAB) für die Dauer von f setzen.</summary>
    private static T WithHost<T>(Func<string, string, string> host, Func<T> f, Func<Exception, T> failed)
    {
        Api.GetType("MatPerfekt.Scripting.Host")!.GetField("Call")!.SetValue(null, host);
        var oldOut = Console.Out;
        var oldCulture = System.Globalization.CultureInfo.CurrentCulture;
        System.Globalization.CultureInfo.CurrentCulture = System.Globalization.CultureInfo.InvariantCulture;
        using var writer = new HostWriter(host);
        Console.SetOut(writer);
        try { return f(); }
        catch (TargetInvocationException tie) when (tie.InnerException is { } ex) { return failed(ex); }
        finally
        {
            writer.Flush();
            Console.SetOut(oldOut);
            System.Globalization.CultureInfo.CurrentCulture = oldCulture;
        }
    }
}

/// <summary>Leitet Console.Write zeilenweise als "print" an den Host weiter.</summary>
internal sealed class HostWriter(Func<string, string, string> host) : TextWriter
{
    private readonly System.Text.StringBuilder line = new();
    public override System.Text.Encoding Encoding => System.Text.Encoding.UTF8;
    public override void Write(char value)
    {
        if (value == '\n') { Send(); return; }
        if (value != '\r') line.Append(value);
    }
    public override void Write(string? value) { if (value != null) foreach (var c in value) Write(c); }
    public override void Flush() { if (line.Length > 0) Send(); }
    private void Send()
    {
        host("print", System.Text.Json.JsonSerializer.Serialize(line.ToString(), ScriptJson.Default.String));
        line.Clear();
    }
}
