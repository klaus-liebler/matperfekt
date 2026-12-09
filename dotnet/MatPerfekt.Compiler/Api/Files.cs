// Dateien im Projektordner lesen und schreiben (wie readmatrix, readtable, writematrix, writetable, readlines, writelines).
// Der Browser schickt beim Start eines Skripts, das Dateien liest, die Textdateien des Projekts mit; geschriebene Dateien
// landen sofort im Projektordner und sind im selben Lauf wieder lesbar. CSV mit Komma, Semikolon (deutsches Excel mit
// Dezimalkomma), Tabulator oder Leerzeichen als Trenner.
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    /// <summary>Tabelle aus einer CSV-Datei: Spaltennamen und Zahlen; t["Zeit"] ist eine Spalte.</summary>
    public sealed class DataTable
    {
        public string[] Names { get; }
        public Matrix Data { get; }
        public DataTable(string[] names, Matrix data)
        {
            if (names.Length != data.Cols) throw new ArgumentException($"DataTable: {names.Length} Namen für {data.Cols} Spalten");
            Names = names; Data = data;
        }
        /// <summary>Spalte nach Name (Groß-/Kleinschreibung egal)</summary>
        public double[] this[string name]
        {
            get
            {
                int i = Array.FindIndex(Names, n => string.Equals(n, name, StringComparison.OrdinalIgnoreCase));
                if (i < 0) throw new KeyNotFoundException($"Spalte \"{name}\" gibt es nicht. Vorhanden: {string.Join(", ", Names)}");
                return Data.GetColumn(i);
            }
        }
        public double[] this[int column] => Data.GetColumn(column);
        public int Height => Data.Rows;
        public int Width => Data.Cols;
        public override string ToString() => $"{Height}×{Width} Tabelle: {string.Join(", ", Names)}";
    }

    public static partial class Script
    {
        /// <summary>Text einer Datei im Projekt (Name mit oder ohne Ordner)</summary>
        private static (string Path, string Text) ReadProjectFile(string name, string fn)
        {
            if (string.IsNullOrWhiteSpace(name)) throw new ArgumentException($"{fn}: Dateiname fehlt");
            var json = Host.Call("read-file", JsonSerializer.Serialize(new { name }));
            using var doc = JsonDocument.Parse(json);
            var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object) throw new ArgumentException($"{fn}: Datei \"{name}\" gibt es im Projekt nicht");
            if (r.TryGetProperty("error", out var e)) throw new ArgumentException($"{fn}: {e.GetString()}");
            return (r.GetProperty("path").GetString(), r.GetProperty("text").GetString());
        }

        private static void WriteProjectFile(string name, string text, string fn)
        {
            if (string.IsNullOrWhiteSpace(name)) throw new ArgumentException($"{fn}: Dateiname fehlt");
            var json = Host.Call("write-file", JsonSerializer.Serialize(new { name, text }));
            if (json != null && json.Contains("\"error\""))
            {
                using var doc = JsonDocument.Parse(json);
                throw new InvalidOperationException($"{fn}: {doc.RootElement.GetProperty("error").GetString()}");
            }
        }

        /// <summary>Zeilen einer Textdatei (wie readlines)</summary>
        public static string[] Readlines(string file)
        {
            var text = ReadProjectFile(file, "Readlines").Text;
            var lines = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            return lines.Length > 0 && lines[^1] == "" ? lines[..^1] : lines;
        }

        /// <summary>Zeilen in eine Textdatei schreiben (wie writelines)</summary>
        public static void Writelines(IEnumerable<string> lines, string file) => WriteProjectFile(file, string.Join("\n", lines) + "\n", "Writelines");

        /// <summary>
        /// Zahlen aus einer CSV- oder Textdatei (wie readmatrix): Trenner und Kopfzeilen werden erkannt, leere oder
        /// nicht lesbare Felder werden NaN, kurze Zeilen mit NaN aufgefüllt. delimiter: "," ";" "\t" " " erzwingen,
        /// headerLines: Zahl der Kopfzeilen erzwingen.
        /// </summary>
        public static Matrix Readmatrix(string file, string delimiter = null, int headerLines = -1) => ParseCsv(ReadProjectFile(file, "Readmatrix").Text, delimiter, headerLines, "Readmatrix").Data;

        /// <summary>
        /// Tabelle aus einer CSV-Datei (wie readtable): Namen aus der letzten Kopfzeile (sonst Var1, Var2 …), Werte als
        /// Zahlen. t["Zeit"] ist eine Spalte, t.Data die ganze Matrix.
        /// </summary>
        public static DataTable Readtable(string file, string delimiter = null, int headerLines = -1) => ParseCsv(ReadProjectFile(file, "Readtable").Text, delimiter, headerLines, "Readtable");

        /// <summary>Matrix als CSV schreiben (wie writematrix); delimiter "," (Vorgabe), ";", "\t" oder " "</summary>
        public static void Writematrix(Matrix m, string file, string delimiter = ",")
        {
            var sb = new StringBuilder();
            for (int i = 0; i < m.Rows; i++)
                sb.Append(string.Join(delimiter, Enumerable.Range(0, m.Cols).Select(j => CsvNum(m[i, j], delimiter)))).Append('\n');
            WriteProjectFile(file, sb.ToString(), "Writematrix");
        }

        /// <summary>Vektor als eine Zeile schreiben (wie writematrix bei einem Zeilenvektor)</summary>
        public static void Writematrix(double[] v, string file, string delimiter = ",") => Writematrix(Matrix.FromRows(v), file, delimiter);

        /// <summary>Tabelle mit Kopfzeile schreiben (wie writetable)</summary>
        public static void Writetable(DataTable t, string file, string delimiter = ",")
        {
            var sb = new StringBuilder(string.Join(delimiter, t.Names.Select(n => n.Contains(delimiter) ? $"\"{n}\"" : n))).Append('\n');
            for (int i = 0; i < t.Height; i++)
                sb.Append(string.Join(delimiter, Enumerable.Range(0, t.Width).Select(j => CsvNum(t.Data[i, j], delimiter)))).Append('\n');
            WriteProjectFile(file, sb.ToString(), "Writetable");
        }

        /// <summary>Tabelle aus benannten Spalten: Table(("t", t), ("y", y)); Spalten gleich lang</summary>
        public static DataTable Table(params (string Name, double[] Values)[] columns)
        {
            if (columns.Length == 0) throw new ArgumentException("Table: keine Spalten");
            int n = columns[0].Values.Length;
            if (columns.Any(c => c.Values.Length != n)) throw new ArgumentException("Table: Spalten verschieden lang");
            var m = new Matrix(n, columns.Length);
            for (int j = 0; j < columns.Length; j++) for (int i = 0; i < n; i++) m[i, j] = columns[j].Values[i];
            return new DataTable(columns.Select(c => c.Name).ToArray(), m);
        }

        private static string CsvNum(double v, string delimiter)
        {
            var s = double.IsNaN(v) ? "NaN" : v.ToString("R", CultureInfo.InvariantCulture);
            return delimiter == ";" ? s.Replace('.', ',') : s; // Semikolon: deutsches Excel, Dezimalkomma
        }

        private static DataTable ParseCsv(string text, string delimiter, int headerLines, string fn)
        {
            var lines = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n').Where(l => l.Trim().Length > 0).ToList();
            if (lines.Count == 0) throw new ArgumentException($"{fn}: Die Datei ist leer");
            delimiter ??= DetectDelimiter(lines.Skip(Math.Max(0, headerLines)).DefaultIfEmpty(lines[^1]).Last());
            bool decimalComma = delimiter != ",";
            var rows = lines.Select(l => SplitCsv(l, delimiter)).ToList();
            double Parse(string f, out bool ok)
            {
                var s = f.Trim();
                if (decimalComma && s.Contains(',') && !s.Contains('.')) s = s.Replace(',', '.');
                ok = double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v);
                if (!ok && (s.Equals("NaN", StringComparison.OrdinalIgnoreCase) || s == "")) { ok = s != ""; return double.NaN; }
                if (!ok && s.Equals("Inf", StringComparison.OrdinalIgnoreCase)) { ok = true; return double.PositiveInfinity; }
                if (!ok && s.Equals("-Inf", StringComparison.OrdinalIgnoreCase)) { ok = true; return double.NegativeInfinity; }
                return ok ? v : double.NaN;
            }
            if (headerLines < 0)
            {
                // Kopfzeilen: führende Zeilen, in denen ein nicht leeres Feld keine Zahl ist. Ausnahme Textspalten (wie
                // „Richtung“ auf/ab aus „Kennlinie messen“): Spalten mit Text in der letzten Zeile zählen nicht, sie werden NaN
                bool Text(string f) { Parse(f, out bool ok); return !ok && f.Trim() != ""; }
                var textCols = rows[^1].Select((f, j) => (f, j)).Where(x => Text(x.f)).Select(x => x.j).ToHashSet();
                if (textCols.Count == rows[^1].Length) textCols.Clear();
                bool Header(string[] r) => r.All(f => Text(f) || f.Trim() == "") || r.Where((f, j) => !textCols.Contains(j)).Any(Text);
                headerLines = 0;
                while (headerLines < rows.Count && Header(rows[headerLines])) headerLines++;
                if (headerLines == rows.Count) throw new ArgumentException($"{fn}: Keine Zeile mit Zahlen gefunden");
            }
            int cols = rows.Skip(headerLines).Max(r => r.Length);
            var data = new Matrix(rows.Count - headerLines, cols);
            for (int i = headerLines; i < rows.Count; i++)
                for (int j = 0; j < cols; j++) data[i - headerLines, j] = j < rows[i].Length ? Parse(rows[i][j], out _) : double.NaN;
            string[] names = headerLines > 0 && rows[headerLines - 1].Length == cols
                ? rows[headerLines - 1].Select((n, j) => n.Trim() == "" ? $"Var{j + 1}" : n.Trim()).ToArray()
                : Enumerable.Range(1, cols).Select(j => $"Var{j}").ToArray();
            return new DataTable(names, data);
        }

        private static string DetectDelimiter(string line)
        {
            int semi = line.Count(c => c == ';'), tab = line.Count(c => c == '\t'), comma = line.Count(c => c == ',');
            if (semi > 0) return ";";
            if (tab > 0) return "\t";
            if (comma > 0) return ",";
            return " ";
        }

        private static string[] SplitCsv(string line, string delimiter)
        {
            if (delimiter == " ") return line.Split((char[])null, StringSplitOptions.RemoveEmptyEntries);
            var fields = new List<string>(); var sb = new StringBuilder(); bool quoted = false;
            for (int i = 0; i < line.Length; i++)
            {
                char c = line[i];
                if (c == '"') { if (quoted && i + 1 < line.Length && line[i + 1] == '"') { sb.Append('"'); i++; } else quoted = !quoted; }
                else if (!quoted && string.CompareOrdinal(line, i, delimiter, 0, delimiter.Length) == 0) { fields.Add(sb.ToString()); sb.Clear(); i += delimiter.Length - 1; }
                else sb.Append(c);
            }
            fields.Add(sb.ToString());
            return fields.ToArray();
        }
    }
}
