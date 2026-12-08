// Zufallszahlen wie rand, randn, randi und rng: ein gemeinsamer Generator, mit Rng(seed) wiederholbar.
// Die Folgen sind andere als in MATLAB (anderer Generator), aber bei gleichem Startwert in MatPerfekt immer dieselben.
#nullable disable
using System;
using System.Linq;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        [ThreadStatic] private static Random rng;
        [ThreadStatic] private static double spare;
        [ThreadStatic] private static bool hasSpare;
        private static Random Gen => rng ??= new Random();

        /// <summary>Zufallsgenerator mit festem Startwert (wie rng(seed)): danach liefern Rand, Randn, Randi und Idinput immer dieselbe Folge.</summary>
        public static void Rng(int seed) { rng = new Random(seed); hasSpare = false; }
        /// <summary>Zufallsgenerator neu aus der Uhr (wie rng("shuffle")).</summary>
        public static void Rng(string mode)
        {
            if (!string.Equals(mode, "shuffle", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException($"Rng: \"{mode}\" gibt es nicht, nur \"shuffle\" oder eine Zahl");
            rng = new Random(); hasSpare = false;
        }

        /// <summary>Eine gleichverteilte Zufallszahl in [0, 1).</summary>
        public static double Rand() => Gen.NextDouble();
        /// <summary>n gleichverteilte Zufallszahlen in [0, 1) (wie rand(n,1)).</summary>
        public static double[] Rand(int n) => Enumerable.Range(0, CheckCount(n, "Rand")).Select(_ => Gen.NextDouble()).ToArray();
        /// <summary>Matrix rows×cols gleichverteilter Zufallszahlen in [0, 1).</summary>
        public static Matrix Rand(int rows, int cols) => Fill(rows, cols, "Rand", () => Gen.NextDouble());

        /// <summary>Eine normalverteilte Zufallszahl (Mittelwert 0, Standardabweichung 1).</summary>
        public static double Randn()
        {
            if (hasSpare) { hasSpare = false; return spare; }
            // Polarmethode nach Marsaglia
            double a, b, s;
            do { a = 2 * Gen.NextDouble() - 1; b = 2 * Gen.NextDouble() - 1; s = a * a + b * b; } while (s >= 1 || s == 0);
            double f = Math.Sqrt(-2 * Math.Log(s) / s);
            spare = b * f; hasSpare = true;
            return a * f;
        }
        /// <summary>n normalverteilte Zufallszahlen (wie randn(n,1)).</summary>
        public static double[] Randn(int n) => Enumerable.Range(0, CheckCount(n, "Randn")).Select(_ => Randn()).ToArray();
        /// <summary>Matrix rows×cols normalverteilter Zufallszahlen.</summary>
        public static Matrix Randn(int rows, int cols) => Fill(rows, cols, "Randn", Randn);

        /// <summary>n ganze Zufallszahlen von 1 bis max (wie randi(max, n, 1)).</summary>
        public static double[] Randi(int max, int n) => Randi(1, max, n);
        /// <summary>n ganze Zufallszahlen von min bis max (wie randi([min max], n, 1)).</summary>
        public static double[] Randi(int min, int max, int n)
        {
            if (max < min) throw new ArgumentException($"Randi: max ({max}) ist kleiner als min ({min})");
            return Enumerable.Range(0, CheckCount(n, "Randi")).Select(_ => (double)Gen.Next(min, max + 1)).ToArray();
        }

        private static int CheckCount(int n, string name) => n >= 0 ? n : throw new ArgumentException($"{name}: Anzahl muss ≥ 0 sein");
        private static Matrix Fill(int rows, int cols, string name, Func<double> f)
        {
            CheckCount(rows, name); CheckCount(cols, name);
            var m = new Matrix(rows, cols);
            for (int i = 0; i < rows; i++) for (int j = 0; j < cols; j++) m[i, j] = f();
            return m;
        }
    }
}
