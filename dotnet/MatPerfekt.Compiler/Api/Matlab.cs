// MatPerfekt Skript-API: Hilfen für aus MATLAB übersetzte Skripte (.m-Import). Elementweise Rechnung auf Vektoren
// (double[] hat in C# keine Operatoren), fprintf/sprintf mit MATLAB-Formaten, mod/rem mit MATLAB-Vorzeichen, Indizes,
// die ein Feld wie in MATLAB wachsen lassen. Auch von Hand nutzbar:
//
//   var y = Times(t, Sin(t));          // y = t .* sin(t)
//   Fprintf("%d: %6.2f\n", k, y[k]);   // fprintf('%d: %6.2f\n', k, y(k+1))
#nullable disable
using System;
using System.Collections;
using System.Globalization;
using System.Linq;
using System.Text;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        // ---- elementweise Rechnung (MATLAB: + - .* ./ .^ mit Vektoren und Zahlen) ----
        private static double[] Zip(double[] a, double[] b, Func<double, double, double> f, string op)
        {
            if (a.Length == 1) return b.Select(v => f(a[0], v)).ToArray();
            if (b.Length == 1) return a.Select(v => f(v, b[0])).ToArray();
            if (a.Length != b.Length) throw new ArgumentException($"{op}: Vektoren verschieden lang ({a.Length} und {b.Length})");
            return a.Select((v, i) => f(v, b[i])).ToArray();
        }
        /// <summary>a + b elementweise</summary>
        public static double[] Plus(double[] a, double[] b) => Zip(a, b, (p, q) => p + q, "+");
        public static double[] Plus(double[] a, double b) => a.Select(v => v + b).ToArray();
        public static double[] Plus(double a, double[] b) => b.Select(v => a + v).ToArray();
        /// <summary>a − b elementweise</summary>
        public static double[] Minus(double[] a, double[] b) => Zip(a, b, (p, q) => p - q, "-");
        public static double[] Minus(double[] a, double b) => a.Select(v => v - b).ToArray();
        public static double[] Minus(double a, double[] b) => b.Select(v => a - v).ToArray();
        /// <summary>a .* b</summary>
        public static double[] Times(double[] a, double[] b) => Zip(a, b, (p, q) => p * q, ".*");
        public static double[] Times(double[] a, double b) => a.Select(v => v * b).ToArray();
        public static double[] Times(double a, double[] b) => b.Select(v => a * v).ToArray();
        /// <summary>a ./ b</summary>
        public static double[] Rdivide(double[] a, double[] b) => Zip(a, b, (p, q) => p / q, "./");
        public static double[] Rdivide(double[] a, double b) => a.Select(v => v / b).ToArray();
        public static double[] Rdivide(double a, double[] b) => b.Select(v => a / v).ToArray();
        /// <summary>a .^ b</summary>
        public static double[] Power(double[] a, double[] b) => Zip(a, b, Math.Pow, ".^");
        public static double[] Power(double[] a, double b) => a.Select(v => Math.Pow(v, b)).ToArray();
        public static double[] Power(double a, double[] b) => b.Select(v => Math.Pow(a, v)).ToArray();
        /// <summary>G^n für Übertragungsfunktionen (n ganzzahlig, auch negativ)</summary>
        public static Tf Power(Tf g, int n)
        {
            Tf r = 1;
            for (int i = 0; i < Math.Abs(n); i++) r *= g;
            return n < 0 ? 1 / r : r;
        }
        /// <summary>−a elementweise</summary>
        public static double[] Neg(double[] a) => a.Select(v => -v).ToArray();

        // ---- elementweise Funktionen auf Vektoren (für Zahlen gelten die aus System.Math) ----
        public static double[] Sin(double[] x) => x.Select(Math.Sin).ToArray();
        public static double[] Cos(double[] x) => x.Select(Math.Cos).ToArray();
        public static double[] Tan(double[] x) => x.Select(Math.Tan).ToArray();
        public static double[] Atan(double[] x) => x.Select(Math.Atan).ToArray();
        public static double[] Exp(double[] x) => x.Select(Math.Exp).ToArray();
        public static double[] Log(double[] x) => x.Select(v => Math.Log(v)).ToArray();
        public static double[] Log10(double[] x) => x.Select(Math.Log10).ToArray();
        public static double[] Sqrt(double[] x) => x.Select(Math.Sqrt).ToArray();
        public static double[] Abs(double[] x) => x.Select(Math.Abs).ToArray();
        public static double[] Floor(double[] x) => x.Select(Math.Floor).ToArray();
        public static double[] Ceil(double[] x) => x.Select(Math.Ceiling).ToArray();
        /// <summary>Runden wie MATLAB: .5 von der Null weg (für Zahlen: Math.Round(x, MidpointRounding.AwayFromZero))</summary>
        public static double[] Round(double[] x) => x.Select(v => Math.Round(v, MidpointRounding.AwayFromZero)).ToArray();
        public static double[] Sign(double[] x) => x.Select(v => (double)Math.Sign(v)).ToArray();
        /// <summary>mod wie MATLAB: Ergebnis hat das Vorzeichen von b, mod(a, 0) = a</summary>
        public static double Mod(double a, double b) => b == 0 ? a : a - Math.Floor(a / b) * b;
        public static double[] Mod(double[] a, double b) => a.Select(v => Mod(v, b)).ToArray();
        /// <summary>rem wie MATLAB: Vorzeichen von a</summary>
        public static double Rem(double a, double b) => b == 0 ? double.NaN : a - Math.Truncate(a / b) * b;

        // ---- Felder ----
        /// <summary>a(i) = v mit 0-basiertem i; das Feld wächst wie in MATLAB (neue Stellen 0)</summary>
        public static void SetAt(ref double[] a, int i, double v)
        {
            if (i < 0) throw new IndexOutOfRangeException($"Index {i + 1} ist kleiner als 1");
            a ??= Array.Empty<double>();
            if (i >= a.Length) Array.Resize(ref a, i + 1);
            a[i] = v;
        }
        /// <summary>Elemente an den 1-basierten Stellen idx (MATLAB: x(idx) mit Indexvektor)</summary>
        public static double[] Pick(double[] x, double[] idx) => idx.Select(k => x[(int)k - 1]).ToArray();
        /// <summary>Zahlen und Vektoren hintereinander (MATLAB: [a, b, c])</summary>
        public static double[] Cat(params object[] parts)
        {
            var r = new System.Collections.Generic.List<double>();
            foreach (var p in parts)
                switch (p)
                {
                    case double d: r.Add(d); break;
                    case int n: r.Add(n); break;
                    case bool b: r.Add(b ? 1 : 0); break;
                    case Matrix m: r.AddRange(m.ToArray()); break;
                    case IEnumerable e: foreach (var v in e) r.Add(Convert.ToDouble(v, CultureInfo.InvariantCulture)); break;
                    default: throw new ArgumentException($"[…]: {p?.GetType().Name ?? "null"} lässt sich nicht anhängen");
                }
            return r.ToArray();
        }
        /// <summary>Wert einer 1×1-Matrix (MATLAB rechnet mit 1×1-Ergebnissen wie mit Zahlen)</summary>
        public static double Scalar(Matrix m) => m.Length == 1 ? m[0, 0] : throw new ArgumentException($"Zahl erwartet, Matrix ist {m.Rows}×{m.Cols}");
        /// <summary>isempty</summary>
        public static bool Isempty(double[] x) => x == null || x.Length == 0;
        public static bool Isempty(string s) => string.IsNullOrEmpty(s);

        // ---- Ausgabe wie fprintf/sprintf ----
        /// <summary>fprintf(format, a, …): Format wird wie in MATLAB wiederholt, bis alle Werte (auch aus Vektoren) verbraucht sind</summary>
        public static void Fprintf(string format, params object[] args)
        {
            var s = Sprintf(format, args);
            // Zeilenweise an die Ausgabe; ein offener Rest wartet auf das nächste fprintf
            pending += s;
            int k;
            while ((k = pending.IndexOf('\n')) >= 0) { Console.WriteLine(pending[..k]); pending = pending[(k + 1)..]; }
        }
        private static string pending = "";

        /// <summary>sprintf(format, a, …) mit %d %i %u %f %e %g %s %c %%, Breite, Genauigkeit, Flags - + 0 # und Leerzeichen</summary>
        public static string Sprintf(string format, params object[] args)
        {
            var values = new System.Collections.Generic.List<object>();
            foreach (var a in args)
                if (a is string || a is char) values.Add(a);
                else if (a is Matrix m) values.AddRange(m.ToArray().Cast<object>());
                else if (a is IEnumerable e) foreach (var v in e) values.Add(v);
                else values.Add(a);
            format = Unescape(format);
            var sb = new StringBuilder();
            int used = 0;
            do
            {
                int start = used;
                bool consumed = false;
                for (int i = 0; i < format.Length; i++)
                {
                    char c = format[i];
                    if (c != '%') { sb.Append(c); continue; }
                    if (i + 1 < format.Length && format[i + 1] == '%') { sb.Append('%'); i++; continue; }
                    int j = i + 1;
                    while (j < format.Length && "-+ 0#".IndexOf(format[j]) >= 0) j++;
                    while (j < format.Length && (char.IsDigit(format[j]) || format[j] == '.')) j++;
                    if (j >= format.Length) { sb.Append(format[i..]); break; }
                    var spec = format[(i + 1)..j];
                    char conv = format[j];
                    i = j;
                    if (used >= values.Count) { if (values.Count > 0 || start > 0) break; sb.Append(""); continue; }
                    sb.Append(Convert1(spec, conv, values[used++]));
                    consumed = true;
                }
                if (!consumed) break;
            } while (used < values.Count);
            return sb.ToString();
        }
        private static string Unescape(string s) => s.Replace("\\n", "\n").Replace("\\t", "\t").Replace("\\\\", "\\");

        private static string Convert1(string spec, char conv, object v)
        {
            string flags = new(spec.TakeWhile(ch => "-+ 0#".IndexOf(ch) >= 0).ToArray()), rest = spec[flags.Length..];
            int dot = rest.IndexOf('.');
            int width = int.TryParse(dot >= 0 ? rest[..dot] : rest, out var w) ? w : 0;
            int prec = dot >= 0 && int.TryParse(rest[(dot + 1)..], out var p) ? p : -1;
            var inv = CultureInfo.InvariantCulture;
            string body;
            double d = v is string or char ? double.NaN : Convert.ToDouble(v, inv);
            switch (conv)
            {
                case 'd': case 'i': case 'u':
                    // MATLAB: keine ganze Zahl → wie %e
                    body = Math.Floor(d) == d && double.IsFinite(d) ? ((long)d).ToString(inv) : ExpFmt(d, prec < 0 ? 6 : prec);
                    break;
                case 'f': case 'F': body = double.IsFinite(d) ? d.ToString("F" + (prec < 0 ? 6 : prec), inv) : Special(d); break;
                case 'e': case 'E': body = ExpFmt(d, prec < 0 ? 6 : prec); if (conv == 'E') body = body.ToUpperInvariant(); break;
                case 'g': case 'G': body = G(d, prec < 0 ? 6 : Math.Max(prec, 1)); break;
                case 's': body = v is string s ? s : v is char ch ? ch.ToString() : Num(d); if (prec >= 0 && body.Length > prec) body = body[..prec]; break;
                case 'c': body = v is string s2 ? s2 : ((char)(int)d).ToString(); break;
                default: body = "%" + spec + conv; break;
            }
            if (conv is not ('s' or 'c') && !body.StartsWith('-'))
                body = (flags.Contains('+') ? "+" : flags.Contains(' ') ? " " : "") + body;
            if (body.Length < width)
                body = flags.Contains('-') ? body.PadRight(width)
                    : flags.Contains('0') && conv is not ('s' or 'c') && double.IsFinite(d) ? Zero(body, width) : body.PadLeft(width);
            return body;
        }
        private static string Zero(string body, int width)
        {
            int sign = body.Length > 0 && "+- ".IndexOf(body[0]) >= 0 ? 1 : 0;
            return body[..sign] + body[sign..].PadLeft(width - sign, '0');
        }
        private static string Special(double d) => double.IsNaN(d) ? "NaN" : d > 0 ? "Inf" : "-Inf";
        private static string ExpFmt(double d, int prec)
        {
            if (!double.IsFinite(d)) return Special(d);
            var s = d.ToString((prec > 0 ? "0." + new string('0', prec) : "0") + "e+00", CultureInfo.InvariantCulture);
            return s;
        }
        private static string G(double d, int prec)
        {
            if (!double.IsFinite(d)) return Special(d);
            if (d == 0) return "0";
            int ex = (int)Math.Floor(Math.Log10(Math.Abs(d)));
            string s;
            if (ex < -4 || ex >= prec)
            {
                s = ExpFmt(d, prec - 1);
                int e = s.IndexOf('e');
                var mant = s[..e].Contains('.') ? s[..e].TrimEnd('0').TrimEnd('.') : s[..e];
                return mant + s[e..];
            }
            s = d.ToString("F" + Math.Max(0, prec - 1 - ex), CultureInfo.InvariantCulture);
            return s.Contains('.') ? s.TrimEnd('0').TrimEnd('.') : s;
        }
    }
}
