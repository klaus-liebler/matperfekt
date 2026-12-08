// Workspace speichern und laden (wie save und load in MATLAB): Save("versuch") schreibt alle übertragbaren Variablen in
// versuch.mpws im Projekt, Load("versuch") liest sie wieder, auch aus .mat-Dateien (MATLAB v5 bis v7; die Web-App
// übersetzt sie vorher in dasselbe Format, web/src/script/mat-file.ts). Format: WorkspaceTransfer.cs.
//
//   Save("messung", "u", "y");            // nur u und y
//   Load("dryer.mat", "u2", "y2");        // nur diese beiden; danach im selben Skript als u2, y2 nutzbar
//   var s = Load("messung"); var y = s.Get<double[]>("y");   // wie S = load(...)
//
// Im Command Window gehen auch "save messung" und "load dryer".
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;

namespace MatPerfekt.Scripting
{
    public static partial class Workspace
    {
        /// <summary>
        /// Alle Variablen jetzt (Workspace und die bisher zugewiesenen des laufenden Skripts); setzt der Skript-Runner.
        /// Ohne Runner (vorübersetzte Tutorial-Skripte): die beobachteten Variablen.
        /// </summary>
        public static Func<List<(string Name, object Value)>> Snapshot = Observed;
        private static List<(string Name, object Value)> Observed() => Watched.Select(w => (w.Name, w.Get())).ToList();
        /// <summary>Nach einem Lauf des Skript-Runners wieder die beobachteten Variablen</summary>
        public static void ResetSnapshot() => Snapshot = Observed;
    }

    public static partial class Script
    {
        private const string WsExt = ".mpws";

        /// <summary>
        /// Speichert Variablen in eine Workspace-Datei (*.mpws) im Projekt, ohne Namen alle. Nicht übertragbare (Modelle,
        /// Funktionen, eigene Klassen) bleiben weg, mit Hinweis. Ohne Endung wird ".mpws" angehängt; .mat schreibt MatPerfekt nicht.
        /// </summary>
        public static void Save(string file, params string[] names)
        {
            var path = SavePath(file);
            var all = Workspace.Snapshot();
            var chosen = all;
            if (names is { Length: > 0 })
            {
                var missing = names.Where(n => !all.Any(v => v.Name == n)).ToArray();
                if (missing.Length > 0) throw new ArgumentException($"Save: Variable {string.Join(", ", missing)} gibt es nicht. Vorhanden: {string.Join(", ", all.Select(v => v.Name))}");
                chosen = names.Select(n => all.Last(v => v.Name == n)).ToList();
            }
            var json = Workspace.Conserve(chosen);
            WriteProjectFile(path, json, "Save");
            var skipped = Workspace.Skipped(json);
            if (skipped.Count > 0) Print($"Save: nicht gespeichert (Typ nicht übertragbar): {string.Join(", ", skipped.Select(s => $"{s.Name} ({s.Type})"))}");
        }

        private static string SavePath(string file)
        {
            if (string.IsNullOrWhiteSpace(file)) throw new ArgumentException("Save: Dateiname fehlt");
            var name = file.Trim();
            if (name.EndsWith(".mat", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("Save: .mat-Dateien schreibt MatPerfekt nicht, nur Workspace-Dateien (*.mpws). Laden geht mit Load(\"….mat\")");
            return name.EndsWith(WsExt, StringComparison.OrdinalIgnoreCase) ? name : name + WsExt;
        }

        /// <summary>
        /// Lädt Variablen aus einer Workspace-Datei (*.mpws) oder einer .mat-Datei (MATLAB v5 bis v7) in den Workspace,
        /// ohne Namen alle. Gleichnamige Variablen werden ersetzt (wie in MATLAB). Ohne Endung wird erst ".mpws", dann ".mat"
        /// gesucht. Steht der Dateiname im Skript als Text da, sind die Variablen danach im selben Skript nutzbar.
        /// Ergebnis: die geladenen Variablen als Struct (wie S = load(...)).
        /// </summary>
        public static Struct Load(string file, params string[] names)
        {
            var (path, text) = ReadWorkspaceFile(file);
            var vars = Workspace.Read(text);
            if (names is { Length: > 0 })
            {
                var missing = names.Where(n => !vars.Any(v => v.Name == n)).ToArray();
                if (missing.Length > 0) throw new ArgumentException($"Load: {path} enthält {string.Join(", ", missing)} nicht. Vorhanden: {string.Join(", ", vars.Select(v => v.Name))}");
                vars = vars.Where(v => names.Contains(v.Name)).ToList();
            }
            foreach (var (name, _, value) in vars) if (value != null) Workspace.Assign(name, value);
            // Was Save schon beim Speichern gemeldet hat (nur Typ), nicht noch einmal; nur Gründe aus dem .mat-Import
            var skipped = Workspace.Skipped(text).Where(s => s.Reason != null && (names is not { Length: > 0 } || names.Contains(s.Name))).ToList();
            if (skipped.Count > 0) Print($"Load: nicht geladen: {string.Join("; ", skipped.Select(s => $"{s.Name} ({s.Reason})"))}");
            return new Struct(vars.Select(v => (v.Name, v.Value)));
        }

        /// <summary>Name und Typ der Variablen einer Datei, ohne sie zu laden (für den Skript-Runner: Felder für Load("…") im selben Skript)</summary>
        public static List<(string Name, string Type, string Code)> LoadPeek(string file, string[] names)
        {
            var list = Workspace.Peek(ReadWorkspaceFile(file).Text);
            return names is { Length: > 0 } ? list.Where(v => names.Contains(v.Name)).ToList() : list;
        }

        private static (string Path, string Text) ReadWorkspaceFile(string file)
        {
            if (string.IsNullOrWhiteSpace(file)) throw new ArgumentException("Load: Dateiname fehlt");
            var name = file.Trim();
            var hasExt = name.EndsWith(WsExt, StringComparison.OrdinalIgnoreCase) || name.EndsWith(".mat", StringComparison.OrdinalIgnoreCase);
            if (hasExt) return ReadProjectFile(name, "Load");
            try { return ReadProjectFile(name + WsExt, "Load"); }
            catch (ArgumentException)
            {
                try { return ReadProjectFile(name + ".mat", "Load"); }
                catch (ArgumentException) { throw new ArgumentException($"Load: weder {name}{WsExt} noch {name}.mat gibt es im Projekt"); }
            }
        }
    }
}
