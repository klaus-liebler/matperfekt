using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Text.Json;
using System.Text.Json.Serialization;
using MatPerfekt.Compiler;
using MatPerfekt.Simulation;

Console.WriteLine("MatPerfekt .NET-Laufzeit bereit");

namespace MatPerfekt.Wasm
{
    /// <summary>Schnittstelle zur Web-App. Aufruf aus TypeScript: exports.MatPerfekt.Wasm.Interop.*</summary>
    [SupportedOSPlatform("browser")]
    public static partial class Interop
    {
        private static readonly BlockCompiler Compiler = new();
        private static readonly List<BlockInstance> Instances = new();
        private static readonly Dictionary<string, int> Slots = new();

        [JSExport]
        public static string Compile(string source)
        {
            var result = Compiler.Compile(source);
            if (result.Success) { Instances.Clear(); Slots.Clear(); }
            return JsonSerializer.Serialize(result, Json.Default.CompileResult);
        }

        /// <summary>Erzeugt (oder ersetzt) die Instanz für eine Block-ID im Diagramm und liefert ihr Handle.</summary>
        [JSExport]
        public static int Instantiate(string blockId, string type)
        {
            if (!Compiler.Types.TryGetValue(type, out var bt)) throw new ArgumentException($"Unbekannter C#-Blocktyp {type}. Bitte neu kompilieren.");
            var inst = new BlockInstance(bt);
            if (Slots.TryGetValue(blockId, out var h)) { Instances[h] = inst; return h; }
            Instances.Add(inst);
            return Slots[blockId] = Instances.Count - 1;
        }

        private static readonly ScriptRunner Runner = new();

        /// <summary>Rückruf in die Web-App (Simulieren, Plotten, Ausgabe). Registriert in web/src/csharp/dotnet.ts.</summary>
        [JSImport("call", "matperfekt-host")]
        private static partial string HostCall(string op, string json);

        /// <summary>Übersetzt ein C#-Skript und führt es aus.</summary>
        [JSExport]
        public static string RunScript(string source) =>
            JsonSerializer.Serialize(Runner.Run(source, HostCall), Json.Default.ScriptResult);

        /// <summary>Wie RunScript, mit Zeitprofil je Zeile.</summary>
        [JSExport]
        public static string RunProfile(string source) =>
            JsonSerializer.Serialize(Runner.Profile(source, HostCall), Json.Default.ScriptResult);

        /// <summary>Prüft ein Skript, ohne es auszuführen.</summary>
        [JSExport]
        public static string CheckScript(string source) =>
            JsonSerializer.Serialize(Runner.Check(source), Json.Default.ScriptResult);

        /// <summary>IntelliSense (ScriptAssist.cs). kind: complete, signature, hover oder describe (source ist dann der Eintrag).</summary>
        [JSExport]
        public static string Assist(string kind, string source, int position, bool blocks) =>
            JsonSerializer.Serialize(kind == "describe" ? Runner.Describe(source) : Runner.Assist(kind, source, position, blocks), Json.Default.AssistResult);

        /// <summary>Befehl aus dem Command Window.</summary>
        [JSExport]
        public static string RunCommand(string source) =>
            JsonSerializer.Serialize(Runner.Command(source, HostCall), Json.Default.ScriptResult);

        /// <summary>Berechnet Blockparameter. expressions und Antwort sind JSON-Listen.</summary>
        [JSExport]
        public static string Evaluate(string expressions) =>
            JsonSerializer.Serialize(Runner.Evaluate(JsonSerializer.Deserialize(expressions, Json.Default.StringArray)!), Json.Default.ParameterValueArray);

        /// <summary>Signal aus der Simulation als Variable speichern.</summary>
        [JSExport] public static void SetSeries(string name, double[] t, double[] y) => Runner.SetSeries(name, t, y);
        [JSExport] public static void ReportVariables() => Runner.Report(HostCall);

        [JSExport] public static void SetParam(int handle, string name, double value) => Instances[handle].SetParam(name, value);
        [JSExport] public static double[] Init(int handle) => Instances[handle].Init();
        [JSExport] public static double[] Output(int handle, double t, double[] u, double[] x) => Instances[handle].Output(t, u, x);
        [JSExport] public static double[] Derivative(int handle, double t, double[] u, double[] x) => Instances[handle].Derivative(t, u, x);

        // ---- Simulationskern (Simulation/*.cs), läuft im Worker web/src/engine/sim-worker.ts ----
        private static Simulator? session;
        private static double[] simData = [];
        private static Func<string, SimBlock?> Blocks => Library.Resolver(CustomBlock.Resolver(Compiler));

        /// <summary>Rechnet ein Modell ganz. Antwort: Kopf als JSON, die Zahlen holt SimData().</summary>
        [JSExport]
        public static string Simulate(string model, int probe, string recording)
        {
            try
            {
                var sim = new Simulator(ParseModel(model), Blocks, probe >= 0 ? probe : null) { Hardware = SimPacking.Recording(recording) };
                sim.Run();
                return SimPacking.Pack(sim, 0, out simData);
            }
            catch (SimulationException e) { simData = []; return SimPacking.Error(e); }
        }

        /// <summary>Zahlen zum letzten Kopf (Simulate, SimAdvance)</summary>
        [JSExport] public static double[] SimData() => simData;

        /// <summary>Beginnt einen Lauf, der Schritt für Schritt weiterrechnet (Echtzeit).</summary>
        [JSExport]
        public static string SimStart(string model, string recording)
        {
            try { session = new Simulator(ParseModel(model), Blocks) { Hardware = SimPacking.Recording(recording) }; return "{}"; }
            catch (SimulationException e) { session = null; return SimPacking.Error(e); }
        }

        /// <summary>Rechnet bis zu steps weitere Schritte. pins: Pin, Messwert, Pin, Messwert … vom Gerät</summary>
        [JSExport]
        public static string SimAdvance(int steps, double[] pins)
        {
            if (session == null) { simData = []; return "{\"error\":\"Kein Lauf gestartet\"}"; }
            try
            {
                if (pins.Length > 0) session.Hardware = new PinSnapshot(pins);
                var from = session.Count;
                for (var i = 0; i < steps && session.Advance(); i++) { }
                return SimPacking.Pack(session, from, out simData);
            }
            catch (SimulationException e) { session = null; simData = []; return SimPacking.Error(e); }
        }

        [JSExport] public static void SimTune(string model) => session?.Tune(ParseModel(model));
        [JSExport] public static void SimStop() => session = null;

        private static SimModel ParseModel(string json) =>
            JsonSerializer.Deserialize(json, Json.Default.SimModel) ?? throw new SimulationException("Kein Modell");
    }

    [JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals)]
    [JsonSerializable(typeof(CompileResult))]
    [JsonSerializable(typeof(ScriptResult))]
    [JsonSerializable(typeof(AssistResult))]
    [JsonSerializable(typeof(string[]))]
    [JsonSerializable(typeof(ParameterValue[]))]
    [JsonSerializable(typeof(SimModel))]
    internal partial class Json : JsonSerializerContext { }
}
