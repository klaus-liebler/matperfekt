// MatPerfekt Skript-API: Aufgaben mit automatischer Prüfung (wie MATLAB Grader, aber im Skript selbst).
// Jede Prüfung schreibt eine Zeile „✓ …“ oder „✗ …“ mit dem Grund; am Ende des Laufs steht die Bilanz
// „☑ Prüfungen: N von M bestanden“ (der Skript-Runner ruft Grader.Finish). Live-Skript und Bericht heben die Zeilen hervor.
#nullable disable
using System;
using System.Linq;

namespace MatPerfekt.Scripting
{
    /// <summary>Zähler der Prüfungen eines Laufs</summary>
    public static class Grader
    {
        public static int Passed, Total;
        private static bool summed = true;
        /// <summary>Vor jedem Lauf (Skript-Runner)</summary>
        public static void Reset() { Passed = Total = 0; summed = true; }
        internal static bool Record(string description, bool ok, string why)
        {
            Total++;
            if (ok) Passed++;
            summed = false;
            Console.WriteLine(ok ? $"✓ {description}" : $"✗ {description}{(string.IsNullOrEmpty(why) ? "" : $": {why}")}");
            return ok;
        }
        internal static string Summary() { summed = true; return $"☑ Prüfungen: {Passed} von {Total} bestanden"; }
        /// <summary>Nach dem Lauf: Bilanz, falls seit der letzten Prüfung keine ausgegeben wurde</summary>
        public static void Finish() { if (!summed && Total > 0) Console.WriteLine(Summary()); }
    }

    public static partial class Script
    {
        /// <summary>Prüfung mit beliebiger Bedingung: Check("Regelkreis stabil", IsStable(T)). Gibt passed zurück.</summary>
        public static bool Check(string description, bool passed) => Grader.Record(description, passed, null);

        /// <summary>Wert nahe am erwarteten: |actual − expected| ≤ tol (Vorgabe 1e-4 wie MATLAB Grader)</summary>
        public static bool CheckNear(string description, double actual, double expected, double tol = 1e-4) =>
            Grader.Record(description, Math.Abs(actual - expected) <= tol, $"ist {Num(actual)}, erwartet {Num(expected)} ± {Num(tol)}");

        /// <summary>Vektor nahe am erwarteten: gleiche Länge, größte Abweichung ≤ tol</summary>
        public static bool CheckNear(string description, double[] actual, double[] expected, double tol = 1e-4)
        {
            if (actual.Length != expected.Length)
                return Grader.Record(description, false, $"{actual.Length} Werte, erwartet {expected.Length}");
            var nan = Array.FindIndex(actual, double.IsNaN);
            if (nan >= 0) return Grader.Record(description, false, $"Element {nan + 1} ist NaN");
            var (dev, at) = actual.Select((a, i) => (Math.Abs(a - expected[i]), i)).DefaultIfEmpty((0.0, 0)).Max();
            return Grader.Record(description, dev <= tol, $"Element {at + 1}: ist {Num(actual[at])}, erwartet {Num(expected[at])} ± {Num(tol)}");
        }

        /// <summary>Wert im Bereich min ≤ value ≤ max (Grenzen auch double.PositiveInfinity): CheckRange("Phasenreserve ≥ 45°", pm, 45, double.PositiveInfinity)</summary>
        public static bool CheckRange(string description, double value, double min, double max) =>
            Grader.Record(description, value >= min && value <= max, $"ist {Num(value)}, erlaubt [{Num(min)}, {Num(max)}]");

        /// <summary>Bilanz jetzt ausgeben; (bestanden, gesamt)</summary>
        public static (int Passed, int Total) CheckSummary()
        {
            Console.WriteLine(Grader.Summary());
            return (Grader.Passed, Grader.Total);
        }
    }
}
