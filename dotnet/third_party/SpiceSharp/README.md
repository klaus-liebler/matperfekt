# SpiceSharp in MatPerfekt

Schaltungssimulator nach SPICE 3f5 (OP, DC, AC, Transient, Rauschen; R, L, C, gekoppelte L, Dioden, BJT Gummel-Poon,
MOSFET Level 1–3, JFET, gesteuerte Quellen, Schalter, Leitungen), als Quelltext übernommen und von uns gepflegt.

Herkunft (alle MIT, Lizenztexte `LICENSE`, `SpiceSharpBehavioral/LICENSE`, `SpiceSharpParser/LICENSE`):

| Ordner | Quelle | Commit |
|---|---|---|
| `SpiceSharp/`, `SpiceSharpGenerator/`, `SpiceSharpTest/` | https://github.com/SpiceSharp/SpiceSharp (Sven Boulanger und andere) | `fcdb729` (16.6.2026) |
| `SpiceSharpBehavioral/`, `SpiceSharpBehavioralTest/` | https://github.com/SpiceSharp/SpiceSharpBehavioral (B-Quellen, Laplace-Quellen, Ausdrücke) | `37cefa9` (1.9.2024) |
| `SpiceSharpParser/`, `SpiceSharpParser.CustomComponents/`, `SpiceSharpParser.Tests/`, `SpiceSharpParser.IntegrationTests/`, `SpiceSharpParser.Testing/`, `circuits/` | https://github.com/SpiceSharp/SpiceSharpParser (Netzlisten nach SPICE/LTspice, `.model`, `.subckt`, `.meas`, `.step`, LTspice-A-Bauteile; `circuits/` = Kochbuch-Schaltungen mit dokumentierten Messwerten) | `d8fb6dc` (30.11.2026) |

`SpiceSharpGenerator/` ist ein Roslyn-Source-Generator (Parameterzugriff, Verhaltensfabriken, ParameterSets).

Tests (etwa 1,5 min zusammen): `SpiceSharpTest` (292, Referenzwerte Spice 3f5), `SpiceSharpBehavioralTest` (665),
`SpiceSharpParser.Tests` (697, davon 24 schon upstream übersprungen; enthält die Kochbuch-Schaltungen),
`SpiceSharpParser.IntegrationTests` (997, 2 upstream übersprungen).

## Änderungen gegenüber SpiceSharp

Ziel: keine Reflection über Member und keine Codeerzeugung zur Laufzeit. Alle Bibliotheken sind
`IsTrimmable`/`IsAotCompatible`, Trim- und AOT-Warnungen sind Fehler. Getrimmt unter WebAssembly geprüft (Chromium,
12.12.2026): RC-Sprungantwort, AC, Arbeitspunkt mit Diode/BJT, Netzliste mit `.model`, B-Quelle und `.meas`.
Größe im Browser (Brotli): SpiceSharp 191 kB, Behavioral 42 kB, Parser 158 kB.

### SpiceSharp

1. **ParameterSets**: SpiceSharp suchte die Schnittstellen `IParameterized<P>` per `GetInterfaces()` und las
   `GetProperty("Parameters")`. Jetzt schreibt `SpiceSharpGenerator/ParameterSetsGenerator.cs` die Eigenschaft beim
   Kompilieren in jede Klasse. Solche Klassen müssen `partial` sein (sonst Fehler SSG0001); deshalb sind rund 20 Klassen
   zusätzlich `partial`. `SpiceSharpTest/MatPerfekt/ParameterSetsTests.cs` vergleicht per Reflection (nur im Test) mit dem
   alten Verhalten.
2. **Typ-Wörterbücher** (`General/TypeDictionary`): `InterfaceCache`/`InheritanceCache` (Schnittstellen und Basisklassen per
   Reflection) entfallen. `TypeIndex.cs` prüft eine angefragte Schnittstelle mit `Type.IsAssignableFrom` (dieselbe Prüfung
   wie `is`) gegen die gespeicherten Typen und merkt sich das Ergebnis. `Keys` liefert nur noch die direkt eingetragenen Typen.
3. **Entfernt**: `ISimulation.States`, `IBehavioral.Behaviors`, `UsesBehavior(Type)` (Typlisten per Reflection, intern
   ungenutzt; die generischen `UsesState<S>()`, `UsesBehaviors<B>()` bleiben), `General/Reflection` (Parameter-Doku per
   Reflection; ein Ersatz für die Oberfläche kommt aus dem Generator, wenn er gebraucht wird), die veraltete
   Binärserialisierung der Ausnahmen (`[Serializable]`, `GetObjectData`).
4. Kleinigkeiten: Pfad `../Common/docs.xml` (Groß-/Kleinschreibung unter Linux), Ziel net10.0, eigene Build-Einstellungen
   ohne Paketbau.
5. `Properties/Resources.resx`: Generator `ResXFileCodeGenerator` statt `PublicResXFileCodeGenerator`, die Klasse
   `Resources` in `Resources.Designer.cs` ist `internal` (nur intern benutzt; öffentlich warnte sie CS1591 ohne
   XML-Kommentar). Wird die Datei neu erzeugt, kommt dasselbe heraus (17.12.2026).

### SpiceSharpBehavioral

1. **Ausdrücke ohne Reflection.Emit**: `RealFunctionBuilder`/`ComplexFunctionBuilder` erzeugten IL in einer `DynamicMethod`.
   Jetzt wird jeder Knoten des Ausdrucks zu einer Closure, die die Closures ihrer Kinder aufruft
   (`Builders/Functions/IFunctionState.cs`). Eigene Funktionen setzen in `FunctionFound` statt IL zu schreiben
   `args.Result = args.State.Call(...)`. `IILState`, `ILState`, `RealILState`, `ComplexILState` entfallen.
2. `sgn` und `round` erzeugten für komplexe Argumente ungültiges IL; jetzt wirken sie auf den Realteil.
3. `BehavioralContributions`: kein `Expression.Compile` mehr (nur `double` und `Complex` werden gebraucht).
4. Veraltete Binärserialisierung der Ausnahmen entfernt.
5. `Properties/Resources`: wie bei SpiceSharp `internal` (Generator `ResXFileCodeGenerator`, 17.12.2026).

### SpiceSharpParser

1. `SpiceSharpCSharpWriter` entfernt (übersetzte die Netzliste mit Roslyn zur Laufzeit). Der Writer, der C#-Quelltext
   erzeugt (`ModelWriters/CSharp`), bleibt.
2. `MosfetModelGenerator.AddLevel/AddGenericLevel` und `MosfetGenerator.AddMosfet` nehmen eine Fabrik
   (`name => new Mosfet3Model(name)`) statt `Activator.CreateInstance`.
3. `Readers/Controls/PrintControl.cs`: `catch (Exception)` ohne die ungenutzte Variable `ex` (Warnung CS0168, 17.12.2026).
3. `SaveControl`, `LexerGrammarBuilder`: Typprüfungen mit `is`/`IsInstanceOfType` statt `GetTypeInfo()`.
4. Abhängigkeiten auf die Quelltext-Projekte hier statt auf NuGet; der BSIM-Test entfällt (SpiceSharpBSIM ist nicht
   übernommen). Include-Pfade in `circuits/digital-milestone-*` angepasst. `IdealDiodeModel` ist `partial`.
5. `.include`/`.lib` über austauschbare Dateizugriffe: `SpiceNetlistParserSettings.FileReader` und `FileExists`
   (leer: wie bisher `System.IO`). MatPerfekt liest damit Projektdateien im Browser (`Api/Circuit.cs`).
