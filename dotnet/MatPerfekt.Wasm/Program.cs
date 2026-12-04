using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Text.Json;
using System.Text.Json.Serialization;
using MatPerfekt.Compiler;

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

        [JSExport] public static void SetParam(int handle, string name, double value) => Instances[handle].SetParam(name, value);
        [JSExport] public static double[] Init(int handle) => Instances[handle].Init();
        [JSExport] public static double[] Output(int handle, double t, double[] u, double[] x) => Instances[handle].Output(t, u, x);
        [JSExport] public static double[] Derivative(int handle, double t, double[] u, double[] x) => Instances[handle].Derivative(t, u, x);
    }

    [JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
    [JsonSerializable(typeof(CompileResult))]
    [JsonSerializable(typeof(ScriptResult))]
    internal partial class Json : JsonSerializerContext { }
}
