using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;
using static MatPerfekt.Tests.MatlabVergleichTests;

namespace MatPerfekt.Tests;

// Grundkurs-Beispiele mit Sollwerten (Recherche: tests/beispielkatalog/recherche/sammlungen.md, Teil B).
// Die Algorithmen (Schleifen, Indizierung) stehen bewusst ausgeschrieben da: so muss ein .m→C#-Übersetzer sie erzeugen.
public partial class BeispielkatalogTests
{
    private const string QKRcHail = "https://rosettacode.org/wiki/Hailstone_sequence",
        QKRcHorner = "https://rosettacode.org/wiki/Horner%27s_rule_for_polynomial_evaluation",
        QKRcKron = "https://rosettacode.org/wiki/Kronecker_product",
        QKRcCount = "https://rosettacode.org/wiki/Count_occurrences_of_a_substring",
        QKRcGauss = "https://rosettacode.org/wiki/Gaussian_elimination",
        QKRcInt = "https://rosettacode.org/wiki/Numerical_integration",
        QKRcSeries = "https://rosettacode.org/wiki/Sum_of_a_series",
        QKOctIdx = "https://docs.octave.org/latest/Index-Expressions.html",
        QKSwc = "https://swcarpentry.github.io/matlab-novice-inflammation/aio.html",
        QKEuler = "https://www.mathworks.com/matlabcentral/cody/groups/48",
        QKMit6057 = "https://ocw.mit.edu/courses/6-057-introduction-to-matlab-january-iap-2019/423579f5ea43458ac6be3be78432870e_MIT6_057IAP19_hw1.pdf",
        QKLinge = "https://library.oapen.org/bitstream/20.500.12657/27998/1/1001999.pdf",
        QKMuenster = "https://www.uni-muenster.de/AMM/num/Vorlesungen/MATLAB-Kurs_SS12/Skript/matlab-einfuehrung.pdf",
        QKTueb = "https://www.math.uni-tuebingen.de/user/stke/archiv/lehre/ws-2011-12/m1bgg/exercises/matlab_einfuehrung.pdf",
        QKTum = "https://www.math.cit.tum.de/fileadmin/w00ccg/algebra/people/karpfinger/Aufgabensammlung1.pdf";

    private static Fall[] FaelleKurs =>
    [
        // ---- Hailstone/Collatz ----
        new("kurs.hailstone.27.laenge", QKRcHail, () => (double)KursHilfe.Hailstone(27).Length, Soll: 112.0, Tol: 0),
        new("kurs.hailstone.27.anfang", QKRcHail, () => KursHilfe.Hailstone(27)[..4], Soll: new double[] { 27, 82, 41, 124 }, Tol: 0),
        new("kurs.hailstone.27.ende", QKRcHail, () => KursHilfe.Hailstone(27)[^4..], Soll: new double[] { 8, 4, 2, 1 }, Tol: 0),
        new("kurs.hailstone.laengste", QKRcHail, () => KursHilfe.LaengsteHailstone(100000), Soll: new double[] { 77031, 351 }, Tol: 0),

        // ---- Horner ----
        new("kurs.horner.schleife", QKRcHorner, () => KursHilfe.Horner([-19, 7, -4, 6], 3), Soll: 128.0, Tol: 0),
        new("kurs.horner.polyval", QKRcHorner, () => Polyval([6, -4, 7, -19], 3), Soll: 128.0, Tol: 0),

        // ---- Kronecker-Produkt ----
        new("kurs.kron.2x2", QKRcKron, () => Kron(M("1 2; 3 4"), M("0 5; 6 7")), Soll: M("0 5 0 10; 6 7 12 14; 0 15 0 20; 18 21 24 28"), Tol: 0),
        new("kurs.kron.2x2.schleife", QKRcKron, () => KursHilfe.KronSchleife(M("1 2; 3 4"), M("0 5; 6 7")),
            Soll: M("0 5 0 10; 6 7 12 14; 0 15 0 20; 18 21 24 28"), Tol: 0),
        // zweites Beispiel (Kreuz aus Rahmen, 9×12): nur MATLAB-Vergleich
        new("kurs.kron.kreuz", QKRcKron, () => Kron(M("0 1 0; 1 1 1; 0 1 0"), M("1 1 1 1; 1 0 0 1; 1 1 1 1"))),

        // ---- Teilstrings zählen (MATLAB: count bzw. strfind) ----
        new("kurs.substring.th", QKRcCount, () => (double)KursHilfe.Zaehlen("the three truths", "th", false), Soll: 3.0, Tol: 0),
        new("kurs.substring.abab.ohne", QKRcCount, () => (double)KursHilfe.Zaehlen("ababababab", "abab", false), Soll: 2.0, Tol: 0),
        new("kurs.substring.abab.mit", QKRcCount, () => (double)KursHilfe.Zaehlen("ababababab", "abab", true), Soll: 4.0, Tol: 0),

        // ---- Gauß-Elimination 6×6 ----
        new("kurs.gauss.mldivide", QKRcGauss, () => Solve(KursHilfe.GaussA, KursHilfe.GaussB),
            Soll: new[] { -0.01, 1.602790394502114, -1.6132030599055613, 1.24549412, -0.49098972, 0.0657607 }, Tol: 1e-5, Boden: 0),
        new("kurs.gauss.schleife", QKRcGauss, () => KursHilfe.Gauss(KursHilfe.GaussA, KursHilfe.GaussB),
            Soll: new[] { -0.01, 1.602790394502114, -1.6132030599055613, 1.24549412, -0.49098972, 0.0657607 }, Tol: 1e-5, Boden: 0, TolMatlab: 1e-7),

        // ---- Numerische Integration (Trapez nachgerechnet, Simpson gegen die exakten Werte der Seite) ----
        new("kurs.integration.trapez", QKRcInt, () => new[]
            {
                KursHilfe.Trapez(x => x * x * x, 0, 1, 100), KursHilfe.Trapez(x => 1 / x, 1, 100, 1000),
                KursHilfe.Trapez(x => x, 0, 5000, 5000000), KursHilfe.Trapez(x => x, 0, 6000, 6000000),
            }, Soll: new[] { 0.250025, 4.605986, 12500000, 18000000 }, Von: Herkunft.Nachgerechnet, Tol: 2e-7, Boden: 0, TolMatlab: 1e-9),
        new("kurs.integration.simpson", QKRcInt, () => new[] { KursHilfe.Simpson(x => x * x * x, 0, 1, 100), KursHilfe.Simpson(x => 1 / x, 1, 100, 1000) },
            Soll: new[] { 0.25, 4.605170 }, Tol: 2e-7, Boden: 0),
        new("kurs.integration.trapz", QKRcInt, () => { var x = Linspace(0, 1, 101); return Trapz(x, x.Select(v => v * v * v).ToArray()); },
            Soll: 0.250025, Von: Herkunft.Nachgerechnet, Tol: 1e-12, Boden: 0),

        // ---- Indizierung (1-basiert, spaltenweise, end) ----
        new("kurs.index.reshape3d", QKOctIdx, () => KursHilfe.Linear(Arange(1, 8), 2 - 1 + (1 - 1) * 2 + (2 - 1) * 4), Soll: 6.0, Tol: 0),
        new("kurs.index.linear", QKOctIdx, () => KursHilfe.Linear(M("1 2 3; 4 5 6; 7 8 9"), 4 - 1), Soll: 2.0, Tol: 0),
        new("kurs.index.bereich", QKOctIdx, () => new[] { 3, 4, 5 }.Select(k => KursHilfe.Linear(M("1 2 3; 4 5 6; 7 8 9"), k - 1)).ToArray(), Soll: new double[] { 7, 2, 5 }, Tol: 0),
        new("kurs.index.liste", QKOctIdx, () => new[] { 1, 2, 2, 1 }.Select(k => KursHilfe.Linear(M("1 2 3; 4 5 6; 7 8 9"), k - 1)).ToArray(), Soll: new double[] { 1, 4, 4, 1 }, Tol: 0),
        new("kurs.index.endhalb", QKOctIdx, () => { double[] a = [1, 2, 3, 4]; return a[..(a.Length / 2)]; }, Soll: new double[] { 1, 2 }, Tol: 0),
        new("kurs.index.rueckwaerts", QKOctIdx, () => { double[] a = [1, 2, 3, 4]; return Enumerable.Range(0, a.Length).Select(i => a[a.Length - 1 - i]).ToArray(); },
            Soll: new double[] { 4, 3, 2, 1 }, Tol: 0),
        new("kurs.index.logisch", QKOctIdx, () => KursHilfe.Spaltenweise(M("1 2; 3 4")).Where(v => v <= 2).ToArray(), Soll: new double[] { 1, 2 }, Tol: 0),
        new("kurs.index.logischlinear", QKOctIdx, () =>
            {
                var d = KursHilfe.Spaltenweise(M("1 2 3; 4 5 6")); bool[] idx = [true, false, false, true];
                return Enumerable.Range(0, idx.Length).Where(i => idx[i]).Select(i => d[i]).ToArray();
            }, Soll: new double[] { 1, 5 }, Tol: 0),

        // ---- Software Carpentry (ohne CSV-Datensatz) ----
        new("kurs.swc.magic8", QKSwc, () => Magic(8)[4, 5], Soll: 38.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.swc.vorzeichensummen", QKSwc, () =>
            {
                double pos = 0, neg = 0;
                foreach (var v in new double[] { -5, 3, 2, -1, 9, 6 }) { if (v > 0) pos += v; else neg += v; }
                return new[] { pos, neg };
            }, Soll: new double[] { 20, -6 }, Tol: 0),
        new("kurs.swc.pfund", QKSwc, () => 55 * 2.2, Soll: 121.0, Tol: 1e-12),

        // ---- Project QKEuler 1–10 (Ergebnisse nachgerechnet, Cody-Beispiel unter 10 → 23 steht im Aufgabentext) ----
        new("kurs.euler.1.bsp", QKEuler, () => KursHilfe.Pe1(10), Soll: 23.0, Tol: 0),
        new("kurs.euler.1", QKEuler, () => KursHilfe.Pe1(1000), Soll: 233168.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.euler.2", QKEuler, () => KursHilfe.Pe2(), Soll: 4613732.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.euler.3", QKEuler, () => KursHilfe.Pe3(600851475143), Soll: 6857.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.euler.4", QKEuler, () => KursHilfe.Pe4(), Soll: 906609.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.euler.5", QKEuler, () => KursHilfe.Pe5(), Soll: 232792560.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.euler.6", QKEuler, () => KursHilfe.Pe6(), Soll: 25164150.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.euler.7", QKEuler, () => KursHilfe.Pe7(10001), Soll: 104743.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.euler.9", QKEuler, () => KursHilfe.Pe9(), Soll: 31875000.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.euler.10", QKEuler, () => KursHilfe.Pe10(2000000), Soll: 142913828922.0, Von: Herkunft.Nachgerechnet, Tol: 0),

        // ---- Reihen ----
        new("kurs.mit6057.geometrisch", QKMit6057, () => Cumsum(Arange(0, 1000).Select(k => Math.Pow(0.99, k)).ToArray())[^1],
            Soll: 99.99572604650625, Von: Herkunft.Nachgerechnet, Tol: 1e-13),
        new("kurs.mit6057.preihe", QKMit6057, () => Cumsum(Arange(1, 500).Select(n => 1 / (n * n)).ToArray())[^1],
            Soll: 1.6429360655148941, Von: Herkunft.Nachgerechnet, Tol: 1e-13),
        new("kurs.reihe.summe", QKRcSeries, () => { double s = 0; for (int k = 1; k <= 1000; k++) s += 1.0 / (k * k); return s; },
            Soll: 1.6439345666815597, Von: Herkunft.Nachgerechnet, Tol: 1e-13),

        // ---- QKLinge/Langtangen ----
        new("kurs.linge.ball", QKLinge, () => 5 * 0.6 - 0.5 * 9.81 * 0.6 * 0.6, Soll: 1.2342, Tol: 1e-12),
        new("kurs.linge.tabelle", QKLinge, () => new[] { 2, 2.55, 3.1 }.Select(t => t * Math.Sin(t)).ToArray(), Soll: new[] { 1.819, 1.422, 0.129 }, Tol: 5e-4),

        // ---- Münster ----
        new("kurs.muenster.roots", QKMuenster, () => Roots(1, 0, -15, -4), Soll: new System.Numerics.Complex[] { 4, -3.7321, -0.2679 }, Art: Art.Menge),
        new("kurs.muenster.poly", QKMuenster, () => PolyFromRoots(2, 5, 1), Soll: new double[] { 1, -8, 17, -10 }, Tol: 1e-12),
        new("kurs.muenster.endeschritt", QKMuenster, () =>
            {
                double[] x = [9, 2, 4, 8, 2, 0, 1, 4, 6, 3, 7];
                var r = new List<double>();
                for (int k = x.Length - 2; k >= 1; k -= 3) r.Add(x[k - 1]); // end-2:-3:1, 1-basiert
                return r.ToArray();
            }, Soll: new double[] { 6, 0, 4 }, Tol: 0),
        new("kurs.muenster.rundung", QKMuenster, () => 1.0 / 1111101 * 1 / 3, Soll: 3.000027300248433e-07, Tol: 1e-14, Boden: 0),

        // ---- Tübingen ----
        new("kurs.tueb.folge", QKTueb, () =>
            {
                var a = new List<double> { 5 };
                for (int n = 1; n < 10; n++) a.Add(4 * a[n - 1]);
                return a[9];
            }, Soll: 1310720.0, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("kurs.tueb.anzahl", QKTueb, () => (double)Arange(0, 10, 0.1).Length, Soll: 101.0, Tol: 0),

        // ---- TUM ----
        new("kurs.tum.winkel", QKTum, () => new[] { Math.Sin(42 * Math.PI / 180), Math.Cos(Math.PI / 7), Math.Atan(1) }, Soll: new[] { 0.6691, 0.9010, 0.7854 }, Tol: 1e-4),
    ];

    private static class KursHilfe
    {
        public static double[] Hailstone(long n)
        {
            var h = new List<double> { n };
            while (n != 1) { n = n % 2 == 0 ? n / 2 : 3 * n + 1; h.Add(n); }
            return h.ToArray();
        }

        public static double[] LaengsteHailstone(int grenze)
        {
            int best = 1, bestLen = 1;
            for (int s = 1; s < grenze; s++)
            {
                long n = s; int len = 1;
                while (n != 1) { n = n % 2 == 0 ? n / 2 : 3 * n + 1; len++; }
                if (len > bestLen) { bestLen = len; best = s; }
            }
            return [best, bestLen];
        }

        /// <summary>Koeffizienten aufsteigend, Schleife rückwärts</summary>
        public static double Horner(double[] c, double x)
        {
            double a = 0;
            for (int i = c.Length - 1; i >= 0; i--) a = a * x + c[i];
            return a;
        }

        public static Matrix KronSchleife(Matrix a, Matrix b)
        {
            var k = new Matrix(a.Rows * b.Rows, a.Cols * b.Cols);
            for (int i = 0; i < a.Rows; i++)
                for (int j = 0; j < a.Cols; j++)
                    for (int p = 0; p < b.Rows; p++)
                        for (int q = 0; q < b.Cols; q++)
                            k[i * b.Rows + p, j * b.Cols + q] = a[i, j] * b[p, q];
            return k;
        }

        public static int Zaehlen(string s, string t, bool ueberlappend)
        {
            int n = 0;
            for (int i = 0; i + t.Length <= s.Length;)
                if (string.CompareOrdinal(s, i, t, 0, t.Length) == 0) { n++; i += ueberlappend ? 1 : t.Length; }
                else i++;
            return n;
        }

        public static Matrix GaussA => M("1 0 0 0 0 0; 1 .63 .39 .25 .16 .10; 1 1.26 1.58 1.98 2.49 3.13; 1 1.88 3.55 6.70 12.62 23.80; 1 2.51 6.32 15.88 39.90 100.28; 1 3.14 9.87 31.01 97.41 306.02");
        public static Matrix GaussB => Col(-.01, .61, .91, .99, .60, .02);

        /// <summary>Elimination mit Spaltenpivotsuche und Rückwärtseinsetzen</summary>
        public static double[] Gauss(Matrix a0, Matrix b0)
        {
            int n = a0.Rows;
            var a = new double[n, n + 1];
            for (int i = 0; i < n; i++) { for (int j = 0; j < n; j++) a[i, j] = a0[i, j]; a[i, n] = b0[i, 0]; }
            for (int k = 0; k < n; k++)
            {
                int p = k;
                for (int i = k + 1; i < n; i++) if (Math.Abs(a[i, k]) > Math.Abs(a[p, k])) p = i;
                for (int j = 0; j <= n; j++) (a[k, j], a[p, j]) = (a[p, j], a[k, j]);
                for (int i = k + 1; i < n; i++)
                {
                    double f = a[i, k] / a[k, k];
                    for (int j = k; j <= n; j++) a[i, j] -= f * a[k, j];
                }
            }
            var x = new double[n];
            for (int i = n - 1; i >= 0; i--)
            {
                double s = a[i, n];
                for (int j = i + 1; j < n; j++) s -= a[i, j] * x[j];
                x[i] = s / a[i, i];
            }
            return x;
        }

        public static double Trapez(Func<double, double> f, double a, double b, int n)
        {
            double h = (b - a) / n, s = (f(a) + f(b)) / 2;
            for (int i = 1; i < n; i++) s += f(a + i * h);
            return s * h;
        }

        /// <summary>je Teilintervall h/6·(f(x) + 4 f(x + h/2) + f(x + h))</summary>
        public static double Simpson(Func<double, double> f, double a, double b, int n)
        {
            double h = (b - a) / n, s = 0;
            for (int i = 0; i < n; i++) { double x = a + i * h; s += f(x) + 4 * f(x + h / 2) + f(x + h); }
            return s * h / 6;
        }

        /// <summary>Elemente spaltenweise wie A(:)</summary>
        public static double[] Spaltenweise(Matrix a) => Enumerable.Range(0, a.Cols).SelectMany(j => Enumerable.Range(0, a.Rows).Select(i => a[i, j])).ToArray();
        public static double Linear(Matrix a, int k) => Spaltenweise(a)[k];
        public static double Linear(double[] a, int k) => a[k];

        public static double Pe1(int n) { double s = 0; for (int i = 1; i < n; i++) if (i % 3 == 0 || i % 5 == 0) s += i; return s; }

        public static double Pe2()
        {
            double a = 1, b = 2, s = 0;
            while (b <= 4e6) { if (b % 2 == 0) s += b; (a, b) = (b, a + b); }
            return s;
        }

        public static double Pe3(long n)
        {
            long f = 2, groesster = 1;
            while (n > 1)
                if (n % f == 0) { n /= f; groesster = f; }
                else f++;
            return groesster;
        }

        public static double Pe4()
        {
            int best = 0;
            for (int a = 100; a <= 999; a++)
                for (int b = a; b <= 999; b++)
                {
                    int p = a * b;
                    var s = p.ToString();
                    if (p > best && s == new string(s.Reverse().ToArray())) best = p;
                }
            return best;
        }

        public static double Pe5()
        {
            long k = 1;
            for (long i = 2; i <= 20; i++) { long a = k, b = i; while (b != 0) (a, b) = (b, a % b); k = k / a * i; }
            return k;
        }

        public static double Pe6() { double s = 0, q = 0; for (int i = 1; i <= 100; i++) { s += i; q += i * i; } return s * s - q; }

        public static double Pe7(int n)
        {
            int anz = 0, z = 1;
            while (anz < n)
            {
                z++;
                bool prim = true;
                for (int d = 2; d * d <= z; d++) if (z % d == 0) { prim = false; break; }
                if (prim) anz++;
            }
            return z;
        }

        public static double Pe9()
        {
            for (int a = 1; a < 1000; a++)
                for (int b = a + 1; a + b < 1000; b++)
                {
                    int c = 1000 - a - b;
                    if (a * a + b * b == c * c) return (double)a * b * c;
                }
            return double.NaN;
        }

        /// <summary>Sieb des Eratosthenes</summary>
        public static double Pe10(int n)
        {
            var zus = new bool[n];
            double s = 0;
            for (int i = 2; i < n; i++)
            {
                if (zus[i]) continue;
                s += i;
                for (long j = (long)i * i; j < n; j += i) zus[j] = true;
            }
            return s;
        }
    }
}
