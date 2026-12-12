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
        // Erst bei Bedarf anlegen: Roslyn ist nachladbar (BlazorWebAssemblyLazyLoad im .csproj). Der Simulations-Worker
        // lädt es nur für C#-Blöcke nach (web/src/csharp/dotnet.ts, loadRoslyn), sonst braucht er es nie.
        private static BlockCompiler? compiler;
        private static BlockCompiler Compiler => compiler ??= new();

        [JSExport]
        public static string Compile(string source)
        {
            var result = Compiler.Compile(source);
            return JsonSerializer.Serialize(result, Json.Default.CompileResult);
        }

        private static ScriptRunner? runner;
        private static ScriptRunner Runner => runner ??= new();

        /// <summary>Rückruf in die Web-App (Simulieren, Plotten, Ausgabe). Registriert in web/src/csharp/dotnet.ts.</summary>
        [JSImport("call", "matperfekt-host")]
        private static partial string HostCall(string op, string json);

        /// <summary>Übersetzt ein C#-Skript und führt es aus.</summary>
        [JSExport]
        public static string RunScript(string source)
        {
            Runner.ResetUi();
            return JsonSerializer.Serialize(Runner.Run(source, HostCall), Json.Default.ScriptResult);
        }

        /// <summary>Bedienelemente und Rückrufe (Interact, Live) vergessen, etwa bevor ein Befehl eine App startet.</summary>
        [JSExport] public static void ResetUi() => CompiledScript.ResetUi();

        /// <summary>Kennung der eingebetteten Skript-API; vorübersetzte Skripte (Tutorials) passen nur zu ihr.</summary>
        [JSExport]
        public static string ScriptApiVersion() => CompiledScript.ApiVersion;

        /// <summary>Führt ein vorübersetztes Skript aus (Base64 der Assembly aus ScriptRunner.Precompile).</summary>
        [JSExport]
        public static string RunCompiled(string image)
        {
            // Ohne ScriptRunner: der braucht Roslyn, das die Web-App für vorübersetzte Skripte nicht lädt
            CompiledScript.ResetUi();
            return JsonSerializer.Serialize(CompiledScript.Run(Convert.FromBase64String(image), HostCall), Json.Default.ScriptResult);
        }

        /// <summary>Regler, Taster oder Takt eines interaktiven Skripts (Ui.cs). Antwort: leer oder Fehlermeldung.</summary>
        [JSExport]
        public static string UiDispatch(string json) => CompiledScript.Dispatch(json, HostCall) ?? "";

        /// <summary>Vor einem Lauf: Zustand der CAN-Messung (Api/CanLink.cs). fresh: ein neues Skript löst das laufende ab.</summary>
        [JSExport] public static void CanStart(string state, bool fresh) => Runner.CanStart(state, fresh);
        /// <summary>Botschaften, Antworten und Takte der CAN-Messung an das Skript. Antwort: CanResult als JSON.</summary>
        [JSExport] public static string CanDispatch(string json) => JsonSerializer.Serialize(Runner.CanDispatch(json, HostCall), Json.Default.CanResult);
        /// <summary>Das Skript an der CAN-Messung ist zu Ende: letzte Werte der Variablen melden.</summary>
        [JSExport] public static void CanEnd() => Runner.CanEnd(HostCall);

        /// <summary>Wie RunScript, mit Zeitprofil je Zeile.</summary>
        [JSExport]
        public static string RunProfile(string source)
        {
            Runner.ResetUi();
            return JsonSerializer.Serialize(Runner.Profile(source, HostCall), Json.Default.ScriptResult);
        }

        /// <summary>Wie RunScript, meldet vor Ausgaben und Diagrammen die Zeile (Live-Skript).</summary>
        [JSExport]
        public static string RunLive(string source)
        {
            Runner.ResetUi();
            return JsonSerializer.Serialize(Runner.Live(source, HostCall), Json.Default.ScriptResult);
        }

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
        /// <summary>Endzustand einer Simulation als Variable speichern.</summary>
        [JSExport] public static void SetState(string name, string json) => Runner.SetState(name, json);
        /// <summary>Anfangszustand aus einer Variablen: {"json": …} oder {"error": …}</summary>
        [JSExport]
        public static string GetState(string name)
        {
            try { return JsonSerializer.Serialize(new Dictionary<string, string> { ["json"] = Runner.GetState(name) }, Json.Default.DictionaryStringString); }
            catch (Exception e) { return JsonSerializer.Serialize(new Dictionary<string, string> { ["error"] = e.Message }, Json.Default.DictionaryStringString); }
        }
        [JSExport] public static void ReportVariables() => Runner.Report(HostCall);

        /// <summary>Workspace übergeben (Tutorial → MatPerfekt): Variablen des letzten Laufs als JSON, ohne Roslyn.</summary>
        [JSExport] public static string ConserveVariables() => CompiledScript.Conserve();
        /// <summary>Gegenstück: Variablen in den Workspace legen. Antwort: ihre Namen als JSON.</summary>
        [JSExport] public static string RestoreVariables(string json) => JsonSerializer.Serialize(Runner.Restore(json), Json.Default.StringArray);

        /// <summary>.m-Import: MATLAB-Skript nach C# übersetzen (ohne Roslyn). Antwort: {code, notes: [{line, severity, message}]}</summary>
        [JSExport] public static string ImportM(string source, string fileName) =>
            JsonSerializer.Serialize(MatPerfekt.Compiler.MImport.MTranslator.Translate(source, fileName), Json.Default.MImportResult);

        // ---- Simulationskern (Simulation/*.cs), läuft im Worker web/src/engine/sim-worker.ts ----
        private static Simulator? session;
        private static double[] simData = [];
        private static Func<string, SimBlock?> Blocks => Library.Resolver(compiler is null ? null : CustomBlock.Resolver(compiler));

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

        /// <summary>
        /// Rechnet bis zu steps weitere Schritte. pins: Pin, Messwert, Pin, Messwert … vom Gerät; can: empfangene
        /// CAN-Botschaften (CanBus.Pack). Was die Blöcke dabei senden, holt SimCanOut ab.
        /// </summary>
        [JSExport]
        public static string SimAdvance(int steps, double[] pins, double[] can)
        {
            if (session == null) { simData = []; return "{\"error\":\"Kein Lauf gestartet\"}"; }
            try
            {
                if (pins.Length > 0) session.Hardware = new PinSnapshot(pins);
                foreach (var f in CanBus.Unpack(can)) session.Can.Receive(f);
                session.Discard(); // abgeholt: Der Speicher wächst auch bei Stoppzeit inf nicht
                for (var i = 0; i < steps && session.Advance(); i++) { }
                return SimPacking.Pack(session, 0, out simData);
            }
            catch (SimulationException e) { session = null; simData = []; return SimPacking.Error(e); }
        }

        /// <summary>Linearisiert ein Modell um einen Arbeitspunkt (Simulation/Linearize.cs). spec: LinSpec als JSON.</summary>
        [JSExport]
        public static string Linearize(string model, string spec)
        {
            try
            {
                var s = JsonSerializer.Deserialize(spec, Json.Default.LinSpec) ?? throw new SimulationException("Keine Angaben zum Linearisieren");
                var sim = new Simulator(ParseModel(model), Blocks);
                return s.Trim != null ? sim.Findop(s.Trim, s.T).ToJson() : JsonSerializer.Serialize(sim.Linearize(s), Json.Default.LinResult);
            }
            catch (SimulationException e) { return SimPacking.Error(e); }
            catch (Exception e) { return SimPacking.Error(new SimulationException($"Linearisieren: {e.Message}")); }
        }

        /// <summary>CAN-Botschaften, die die Blöcke seit dem letzten Aufruf gesendet haben (CanBus.Pack)</summary>
        [JSExport] public static double[] SimCanOut() => session?.Can.TakeOutbox() ?? [];
        /// <summary>
        /// Kanäle für den Echtzeitlauf festlegen (JSON-Liste, Index = Kanalnummer in CanBus.Pack, Eintrag 0 ist der leere
        /// Name = erster Kanal des Hubs). Gleich nach SimStart, vor dem ersten SimAdvance.
        /// </summary>
        [JSExport]
        public static void SimCanChannels(string json)
        {
            if (session == null) return;
            var names = JsonSerializer.Deserialize(json, Json.Default.StringArray) ?? [];
            session.Can.Channels.Clear();
            session.Can.Channels.Add("");
            foreach (var n in names) session.Can.Channel(n);
        }

        [JSExport] public static void SimTune(string model) => session?.Tune(ParseModel(model));
        [JSExport] public static void SimStop() => session = null;

        private static SimModel ParseModel(string json) =>
            JsonSerializer.Deserialize(json, Json.Default.SimModel) ?? throw new SimulationException("Kein Modell");
    }

    [JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals)]
    [JsonSerializable(typeof(CompileResult))]
    [JsonSerializable(typeof(ScriptResult))]
    [JsonSerializable(typeof(CanResult))]
    [JsonSerializable(typeof(AssistResult))]
    [JsonSerializable(typeof(string[]))]
    [JsonSerializable(typeof(Dictionary<string, string>))]
    [JsonSerializable(typeof(ParameterValue[]))]
    [JsonSerializable(typeof(SimModel))]
    [JsonSerializable(typeof(LinSpec))]
    [JsonSerializable(typeof(LinResult))]
    [JsonSerializable(typeof(MatPerfekt.Compiler.MImport.MImportResult))]
    internal partial class Json : JsonSerializerContext { }
}
