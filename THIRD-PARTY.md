# Mitgelieferte Bibliotheken

| Bibliothek | Wofür | Lizenz |
|---|---|---|
| [Math.NET Numerics](https://numerics.mathdotnet.com) 5.0, Copyright Math.NET Project | Matrizen, FFT, Statistik | MIT |
| [Roslyn](https://github.com/dotnet/roslyn) und [.NET](https://github.com/dotnet/runtime) | C#-Compiler und Laufzeit im Browser | MIT |
| [Basic.Reference.Assemblies](https://github.com/jaredpar/basic-reference-assemblies) | Verweise für den C#-Compiler | MIT |
| [Monaco Editor](https://github.com/microsoft/monaco-editor) | Code-Editor | MIT |
| [Lit](https://lit.dev) | Oberfläche | BSD-3-Clause |

## Übernommene Algorithmen und Testdaten

| Quelle | Wo | Lizenz |
|---|---|---|
| [JAMA](https://math.nist.gov/javanumerics/jama/) (orthes/hqr2), NIST/MathWorks | Schur-Zerlegung in `dotnet/MatPerfekt.Compiler/Api/LinAlg.cs` | gemeinfrei |
| [SciPy](https://scipy.org) Testsuite: CAREX/DAREX-Fälle (`test_solvers.py`, `carex_*_data.npz`), Matrixexponential-Fälle (`test_matfuncs.py`), Copyright SciPy Developers | `dotnet/MatPerfekt.Tests/AreBenchmarkData.cs`, `LinAlgReferenceTests.cs`, `LinAlgExtensionTests.cs` | BSD-3-Clause |
