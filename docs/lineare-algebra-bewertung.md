# Lineare Algebra in MatPerfekt: Bewertung und Empfehlung

## Stand 2026-12-06: umgesetzt

- **Alle 13 Befunde behoben** (Matrix.cs, Numerics.cs). `Expm` rechnet jetzt nach Higham 2005 (Padé 3–13) mit exakter Balancierung; alle 14 Burkardt-Fälle aus SciPy bestehen, zufällige Matrizen stimmen mit `scipy.linalg.expm` auf ~1e-13 überein. `A\b` und `Inv` warnen bei (fast) singulären Matrizen wie MATLAB (RCOND-Schätzer nach Hager/Higham) statt abzubrechen; `Inv` einer singulären Matrix ist `Inf`. Neu dabei: `Rcond(A)`, `Rank(A, tol)`, `Pinv(A, tol)`.
- **Neue Datei `Api/LinAlg.cs`:** `EigVectors` (`[V,D] = eig`), `EigSym`, `Schur` (reell, Francis-QR nach JAMA), `SchurComplex`, `Kron`, `Dot`, `Cross`, `Sum/Prod(A, dim)`, `Max/Min(A, [], dim)`, `Max/Min(A, B)`, `Cumsum`, `Cumprod`, `Lyap`, `Dlyap` (Bartels–Stewart), `Care` (Schur-Verfahren nach Laub + ein Newton-Schritt), `Dare` (Doubling-Verfahren SDA), `Lqr`, `Dlqr`.
- **CAREX/DAREX aus SciPy:** alle 15 von SciPy geprüften CAREX-Fälle und 14 der 16 reellen DAREX-Fälle bestehen mit den Toleranzen von SciPy, meist mit 1–2 Größenordnungen Reserve. DAREX 6 und 7 haben ein singuläres R; das bräuchte das erweiterte Matrixbüschel mit QZ-Verfahren und wird mit einer klaren Fehlermeldung abgelehnt.
- **Offen:** QZ (`eig(A,B)`, singuläres R in `Dare`), komplexe Matrizen in der API, `sqrtm`/`logm`. Bei Matrizen gilt `Sum(A, 1)` statt `sum(A)`: ohne Richtung liefern `Sum`, `Max` usw. weiterhin eine Zahl für Vektoren, damit bestehende Skripte gleich bleiben.

Stand der ursprünglichen Prüfung 2026-12-05. Geprüft: `dotnet/MatPerfekt.Compiler/Api/Matrix.cs`, `Numerics.cs` (Zerlegungen, Normen) und Math.NET Numerics 5.0.0.
Prototyp-Tests: `dotnet/MatPerfekt.Tests/LinAlgReferenceTests.cs` (45 Tests: 32 bestehen, 13 „Befunde“ werden übersprungen; mit `MATPERFEKT_BEFUNDE=1` laufen sie und schlagen fehl).

## Kurzfassung

- **Das Fundament taugt.** LU, QR (hoch), Cholesky, SVD-Rekonstruktion, Rang, Null/Orth, `A\b` inkl. MATLAB-Basislösung, Eigenwerte (mit Balancierung) und `expm` bestehen 12 von 13 Fällen der SciPy-„Burkardt“-Sammlung und alle Eigenschaftstests im Stil von numpy.
- **13 Abweichungen** zu MATLAB/numpy, fast alle in unserer dünnen Hülle und mit wenig Code behebbar (Liste unten). Zwei davon liegen in Math.NET selbst (Pinv, SVD-Überlauf, QR breit).
- **Math.NET Numerics wird nicht mehr weiterentwickelt** (letzte Version 5.0.0 vom April 2022). Für den Grundbestand reicht es, für fortgeschrittene Funktionen (Schur, QZ, Riccati, sqrtm/logm, komplexe Matrizen in der API) müssen wir selbst portieren.
- **Empfehlung:** Math.NET behalten, Befunde in der eigenen Schicht beheben, gezielt Algorithmen aus SciPy (BSD-3) bzw. der Fachliteratur nach C# portieren und die Tests aus numpy/scipy als C#-Tests übernehmen (wie hier begonnen). Kein Wechsel der Bibliothek, kein LAPACK-über-WASM.

## Befunde (Qualität)

| # | Befund | Ursache | Aufwand |
|---|---|---|---|
| 1 | `Polyfit` scheitert schon bei Grad 3 mit x ≈ 1000 („Matrix ist singulär“) | Normalgleichungen `(V'V)\(V'y)` quadrieren die Kondition. MATLAB/numpy nehmen QR | klein: vorhandenes `LeastSquares` (Householder mit Pivotsuche) verwenden |
| 2 | `expm` des schlecht skalierten Moler-Beispiels (Burkardt 14) nur ~6 Stellen genau | Padé-Grad 6, Skalierung nach ‖A‖∞ ≤ 0,5, keine Balancierung (Moler/Van Loan 1978) | mittel: Higham 2005 (Padé 13, θ-Tabelle) wie MATLAB/SciPy, ~80 Zeilen. Wichtig, weil `C2d` und `Lsim` auf `Expm` aufbauen |
| 3 | `A\b` und `Inv` werfen bei fast singulären Matrizen (z. B. `hilb(12)`) | eigene Schwelle `min|U_ii| ≤ 1e-14·‖A‖∞` | klein: wie MATLAB rechnen und warnen; RCOND-Schätzer (Hager/Higham, LAPACK `dlacon`) ~40 Zeilen |
| 4 | `Inv`, `Cond(A,1)` bei exakt singulärer Matrix: Ausnahme statt `Inf` | wie 3 | klein |
| 5 | `Norm([1e200 1e200]) = Inf`, `Norm([1e-200 1e-200]) = 0` | `Sqrt(Σ v²)` ohne Skalierung | klein: skaliert summieren (wie BLAS `dnrm2`) |
| 6 | `Norm(1e200·eye(2))` → Math.NET-SVD konvergiert nicht | Überlauf in Math.NET | klein: vor der SVD mit max|a_ij| skalieren |
| 7 | `Pinv(1e-20·A)` falsch (Faktor ~50 daneben) | Math.NET `PseudoInverse` (absolute Toleranz) | klein: eigene Pinv über SVD, Toleranz wie MATLAB `max(m,n)·eps(σ₁)` (gibt es schon in `SvdRank`) |
| 8 | `Pinv(zeros(2,3))` liefert NaN statt Nullen | wie 7 | mit 7 erledigt |
| 9 | `[0 1]*[Inf; 1]` = 1 statt NaN (auch 0·NaN) | Matrixprodukt überspringt Nullen (`if (v == 0) continue`) | trivial: Abkürzung entfernen oder nur bei endlichem B |
| 10 | `Eig([1 1e-11; -1e-11 1])` → 1, 1 statt 1 ± 1e-11i | Imaginärteile < 1e-10·‖A‖ werden auf 0 gesetzt | klein: nur bei echten konjugierten Paaren nicht kürzen; MATLAB schneidet nichts ab |
| 11 | `Qr` für breite Matrizen (m < n) wirft | Math.NET QR kann nur m ≥ n | klein: eigene Householder-QR (Code steckt schon in `LeastSquares`) |
| 12 | `Lu` nur quadratisch | eigene Implementierung | klein |
| 13 | `Solve` von Hilbert-Matrix verweigert, MATLAB liefert Residuum ~1e-16 | wie 3 | mit 3 erledigt |

Was gut ist: `LeastSquares` (Pivot-QR, Toleranz wie MATLAB, Basislösung `[1 2 3]\6 = [0;0;2]`), Rang skalierungsinvariant, `Lu` mit Spaltenpivot (|L| ≤ 1), Rückwärtsfehler von `Solve` bei n ≤ 30 im Bereich eps, `Roots` mit Balancierung (Wilkinson-Polynom Grad 10 auf 1e-9 genau).

## Vollständigkeit gegenüber MATLAB / numpy.linalg / scipy.linalg

Vorhanden: inv, det, `\`, pinv, rank, trace, norm (1, 2, inf, fro), cond, lu, qr, chol, svd, eig (nur Werte), null, orth, expm, poly/roots, magic/hilb/pascal, eps.

Fehlt, nach Nutzen für Regelungstechnik geordnet:

| Funktion | MATLAB | Weg |
|---|---|---|
| Eigenvektoren | `[V,D] = eig(A)` | Math.NET `Evd()` liefert sie schon, nur API |
| `kron`, `dot`, `cross`, `A.^p`, `sum/prod/cumsum` über Matrizen | Grundfunktionen | selbst, trivial |
| Lyapunov | `lyap`, `dlyap` | Bartels–Stewart, braucht reelle Schur-Form |
| Riccati, LQR | `care`, `dare`, `lqr`, `dlqr`, `kalman` | SciPy `solve_continuous_are` (BSD) braucht QZ/geordnete Schur; pragmatisch: Hamilton-Matrix + Schur oder Newton–Kleinman |
| Schur, Hessenberg | `schur`, `hess`, `balance` | Math.NET hat den Code (Hessenberg + QR-Iteration aus JAMA) intern, MIT, kopierbar |
| Matrixfunktionen | `sqrtm`, `logm`, `funm` | Higham (Schur-Verfahren), Vorlage SciPy `_matfuncs_sqrtm`, `logm` (BSD) |
| verallgemeinerte Eigenwerte | `eig(A,B)`, `qz` | QZ selbst portieren (EISPACK `qzhes/qzit`, frei) – aufwendig |
| komplexe Matrizen | überall | Math.NET hat `Matrix<Complex>`; eigene `CMatrix`-Klasse in der API wäre ein größerer Schritt |
| Konditionsschätzer | `rcond`, `condest` | Hager/Higham, klein |
| dünnbesetzte Matrizen | `sparse` | Math.NET hat `SparseMatrix`; erst bei Bedarf |

## Was lässt sich aus numpy/scipy übernehmen?

**Lizenzen:** numpy und SciPy BSD-3-Clause, LAPACK modifiziertes BSD, Math.NET MIT. Alles ist mit unserer Lizenz verträglich (bei der Prüfung MIT, seit 7.12.2026 EUPL-1.2), wenn der Copyright-Hinweis mitkommt (THIRD-PARTY.md ergänzen, Kopfkommentar in der portierten Datei).

**Code portieren – lohnt sich:**
- `expm` nach Higham 2005 (SciPy `_matfuncs_expm.pyx`, MATLAB nutzt dasselbe Verfahren).
- `sqrtm`, `logm` (SciPy, Higham/Al-Mohy).
- `solve_continuous_lyapunov`, `solve_continuous_are`, `solve_discrete_are` (SciPy `_solvers.py`): Python-Code, gut lesbar, aber er ruft LAPACK (`trsyl`, `gges`, `ordqz`). Diese Bausteine müssten wir zusätzlich portieren; das ist der eigentliche Aufwand.
- Bedingungsschätzer `dlacon`/`dlacn2` aus LAPACK (klein, BSD).

**Code portieren – lohnt sich nicht:** LAPACK komplett. Ein reines C#-LAPACK gibt es nur veraltet (DotNumerics, 2015, .NET Framework, Lizenz unklar) oder als Teilmenge (MatFlat, MIT, aber Eigenwerte nur symmetrisch). LAPACK per Emscripten nach WASM zu kompilieren wäre möglich, braucht aber `wasm-tools` und einen C/Fortran-Compiler im Build – das passt nicht zum jetzigen Setup.

**Tests übernehmen – sehr empfehlenswert,** weil die Werte Fakten sind und die Tests klein:
- SciPy `sparse/linalg/tests/test_matfuncs.py`: Burkardt-Sammlung für `expm` (14 Fälle, übernommen), Pascal-Fall (übernommen).
- numpy `linalg/tests/test_linalg.py`: Eigenschaftstests (Rekonstruktion, Orthogonalität, Penrose-Bedingungen, Rückwärtsfehler) für quadratische, hohe, breite, leere und schlecht skalierte Matrizen (übernommen als Muster, noch nicht vollständig).
- SciPy `linalg/tests/test_solvers.py`: Benchmark-Sammlung für Riccati-Gleichungen (CAREX/DAREX, Benner/Laub/Mehrmann). Ideal, sobald `care`/`lqr` kommen.
- SciPy `linalg/tests/test_matfuncs.py`: Fälle für `sqrtm`, `logm`.
- Zusätzlich zu den MATLAB-Dokubeispielen, die wir schon haben.

## Empfohlene Reihenfolge

1. **Befunde 1, 3–13 beheben** (alle in Matrix.cs/Numerics.cs, keine neue Abhängigkeit, ca. ein halber Tag). Die Befund-Tests werden dann normale Tests.
2. **`expm` nach Higham 2005** (Befund 2), weil `C2d`/`Lsim` darauf aufbauen.
3. **`[V,D] = eig`, `kron`, `dot`, `cross`** und Spaltenfunktionen (`Sum`, `Max` …) für Matrizen.
4. **Schur aus Math.NET herauslösen, dann `lyap`/`dlyap`, `care`/`dare`/`lqr`** mit den CAREX/DAREX-Tests aus SciPy. Das schließt die Lücke „lqr/care“ aus der Roadmap.
5. Später: komplexe Matrizen, `sqrtm`/`logm`, `eig(A,B)`.
