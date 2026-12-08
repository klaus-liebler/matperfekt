using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// C#-Blöcke auf dem Gerät: Übersetzung in Bytecode (DeviceCode.cs). Den Interpreter selbst (firmware/common/mp_vm.c) prüft
/// web/test/vm.test.ts gegen die Werte, die dieser Test mit den echten C#-Blöcken ausrechnet und in web/test/fixtures/cs-device.json schreibt.
/// </summary>
public class DeviceCodeTests
{
    private const string Blocks = """
        [Block("Sättigung")]
        public sealed class Saettigung : Block
        {
            [Input]  public double U;
            [Output] public double Y;
            [Param(Tunable = true)] public double Min = -0.4;
            [Param(Tunable = true)] public double Max = 0.3;
            public override void Output(double t) => Y = Clamp(U, Min, Max);
        }

        [Block("PT2", DirectFeedthrough = false)]
        public sealed class Pt2 : Block
        {
            [Input]  public double U;
            [Output] public double Y;
            [State] public double X1, X2;
            [Derivative] public double DX1, DX2;
            [Param(Tunable = true)] public double K = 1, D = 0.3, W0 = 2;
            public override void Output(double t) => Y = X1;
            public override void Derivative(double t)
            {
                DX1 = X2;
                DX2 = W0 * W0 * (K * U - X1) - 2 * D * W0 * X2;
            }
        }

        [Block("Dreieck", DirectFeedthrough = false)]
        public sealed class Dreieck : Block
        {
            [Output] public double Y;
            [Param] public double Periode = 0.37, Amplitude = 2;
            public override void Output(double t)
            {
                var p = t / Periode;
                p -= Math.Floor(p);
                Y = Amplitude * (p < 0.5 ? 4 * p - 1 : 3 - 4 * p);
            }
        }

        // Eigene Methoden werden an der Aufrufstelle eingesetzt
        [Block("Methoden")]
        public sealed class Methoden : Block
        {
            [Input] public double U, V;
            [Output] public double Y;
            [Param] public double Grenze = 0.4;
            private double summe;
            private int aufrufe;

            private static double Quadrat(double a) => a * a;
            private double Begrenzt(double x)
            {
                if (x > Grenze) return Grenze;
                if (x < -Grenze) return -Grenze;
                return x;
            }
            private static int Stufe(double x, int stufen)
            {
                stufen = Math.Max(stufen, 1);
                return (int)Math.Floor(x * stufen + 0.5);
            }
            private void Merken(double x) { summe += x; aufrufe++; }

            public override void Output(double t)
            {
                Merken(U);
                Y = Begrenzt(Quadrat(U) - V) + Stufe(V, 3) * 0.1 + summe / aufrufe + Quadrat(Begrenzt(V + t * 0.1));
            }
        }

        // Fast alles, was auf dem Gerät geht: Felder als Speicher, Schleifen, switch, ganze Zahlen, bool, Math
        [Block("Alles")]
        public sealed class Alles : Block
        {
            [Input] public double U, V, W;
            [Output] public double Y;
            [State] public double X;
            [Derivative] public double DX;
            [Param(Tunable = true)] public double K = 1.5, T = 0.4;
            [Param] public double Modus = 2;
            private int count;
            private bool on = true;
            private double last = -0.25;
            private static readonly double Faktor = 0.5;
            private const int N = 5;

            public override void Init() { X = K * 0.1; count = 3; }

            public override void Output(double t)
            {
                count++;
                double s = 0;
                for (int i = 0; i < N; i++) s += Sin(i * U + t) / (i + 1);
                switch ((int)Modus)
                {
                    case 0: s += 1; break;
                    case 1: s -= V; break;
                    case 2: s += Atan2(V, W + 2) * Faktor; break;
                    default: s = -s; break;
                }
                if (U > 0.3 && V < 0.5 || !on) s += Exp(-Abs(W));
                on = count % 7 != 0;
                var q = count / 3;
                s += q % 4 - (count & 1) + (on ? 0.5 : -0.5);
                s += Sign(W) + Max(U, V) * Min(1, W) + Pow(Abs(U) + 1, 1.5) + Sqrt(Abs(V)) + Tanh(U) * Log(2 + V);
                s += Clamp(X, -0.5, 0.5) + last;
                last = U > 0 ? s * 0.01 : -t * 0.01;
                double r = U;
                while (r > 0.2) r -= 0.15;
                Y = s + r + (U >= V ? 1 : 0) + (W <= 0.1 ? 2 : 0) + (U != W ? 0.125 : 0);
            }

            public override void Derivative(double t) => DX = (K * U - X) / T + Tanh(V) * Cos(t);
        }
        """;

    private static (BlockCompiler, CompileResult) Compile(string source)
    {
        var c = new BlockCompiler();
        var r = c.Compile(source);
        Assert.True(r.Success, string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        return (c, r);
    }

    [Fact]
    public void TranslatesBlocksForTheDevice()
    {
        var (_, r) = Compile(Blocks);
        Assert.Equal(5, r.Blocks.Length);
        foreach (var b in r.Blocks)
        {
            Assert.True(b.DeviceError == null, $"{b.Name}: {b.DeviceError}");
            var p = Convert.FromBase64String(b.Device!);
            Assert.Equal(1, p[0]);
            Assert.Equal(b.Inputs.Length, p[1]);
            Assert.Equal(b.Params.Length, p[2]);
            Assert.Equal(b.States, p[3]);
        }
    }

    [Theory]
    [InlineData("public override void Output(double t) { Console.WriteLine(\"x\"); Y = U; }", "Zeichenketten")]
    [InlineData("private double[] buf = new double[4]; public override void Output(double t) => Y = buf[0];", "Arrays gehen auf dem Gerät nicht")]
    [InlineData("private double F(double a) => a < 1 ? a : F(a / 2); public override void Output(double t) => Y = F(U);", "Rekursive Methoden")]
    [InlineData("private double[] Liste() => new double[2]; public override void Output(double t) => Y = Liste()[0];", "Arrays")]
    [InlineData("[Param] public double K = 1; public override void Output(double t) { K = U; Y = K; }", "Parameter K ist im Block nur lesbar")]
    [InlineData("[Input] public double A, B, C; public override void Output(double t) => Y = U;", "höchstens 3 Eingänge")]
    [InlineData("[Output] public double Z; public override void Output(double t) => Y = Z = U;", "höchstens ein Ausgang")]
    [InlineData("public override void Output(double t) { Y = new Random().NextDouble(); }", "Objekte (new)")]
    [InlineData("public override void Output(double t) { try { Y = U; } finally { Y = 0; } }", "try, catch, finally")]
    public void ExplainsWhatDoesNotWorkOnTheDevice(string body, string message)
    {
        var (_, r) = Compile($$"""
            [Block("Test")]
            public sealed class Test : Block
            {
                [Input] public double U;
                [Output] public double Y;
                {{body}}
            }
            """);
        var b = Assert.Single(r.Blocks);
        Assert.Null(b.Device);
        Assert.Contains(message, b.DeviceError);
    }

    [Fact]
    public void WritesReferenceValuesForTheFirmwareTest()
    {
        var (c, r) = Compile(Blocks);
        var cases = new List<object>();
        foreach (var b in r.Blocks)
            foreach (var modus in b.Name == "Alles" ? new[] { 0.0, 1, 2, 3 } : [double.NaN])
            {
                var inst = new BlockInstance(c.Types[b.Type]);
                var pars = b.Params.Select(p => p.Name == "Modus" ? modus : p.Default).ToArray();
                for (var i = 0; i < pars.Length; i++) inst.SetParam(b.Params[i].Name, pars[i]);
                var init = inst.Init();
                var y = new List<double>();
                var dx = new List<double[]>();
                // Eingänge und Zustände je Schritt: dieselben Formeln in web/test/vm.test.ts
                for (var k = 0; k < 150; k++)
                {
                    var t = k * 0.01;
                    double[] u = [0.9 * Math.Sin(1.3 * t + 0.2), 0.7 * Math.Cos(2.1 * t), 0.5 * Math.Sin(0.7 * t) - 0.2];
                    var x = Enumerable.Range(0, b.States).Select(i => 0.3 * Math.Sin(t + i)).ToArray();
                    y.Add(b.Outputs.Length > 0 ? inst.Output(t, u, x)[0] : 0);
                    if (b.States > 0) dx.Add(inst.Derivative(t, u, x));
                }
                cases.Add(new
                {
                    name = double.IsNaN(modus) ? b.Name : $"{b.Name}, Modus {modus}",
                    program = Convert.FromBase64String(b.Device!).Select(v => (int)v).ToArray(),
                    @params = pars,
                    states = b.States,
                    init, y, dx,
                });
            }
        var file = Path.Combine(RepoRoot(), "web", "test", "fixtures", "cs-device.json");
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        TestFiles.WriteIfChanged(file, JsonSerializer.Serialize(new { comment = "Erzeugt von dotnet/MatPerfekt.Tests/DeviceCodeTests.cs", cases }) + "\n");
    }

    private static string RepoRoot()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
            if (Directory.Exists(Path.Combine(d.FullName, "firmware")) && Directory.Exists(Path.Combine(d.FullName, "web"))) return d.FullName;
        throw new DirectoryNotFoundException("Wurzel des Repos nicht gefunden");
    }
}
