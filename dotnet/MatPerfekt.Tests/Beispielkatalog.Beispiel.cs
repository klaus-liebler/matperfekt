using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

// Vorlage für eine Teildatei: Kennungen mit Präfix des Fachgebiets, Quelle = URL aus dem Katalog
public partial class BeispielkatalogTests
{
    private static Fall[] FaelleBeispiel =>
    [
        // CTM Cruise Control digital: P(s) = 1/(1000 s + 50), ZOH, Ts = 0.02 → 1.999e-5/(z − 0.999)
        new("rt.ctm.cruise.c2d.num", "https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/digCCRL.html",
            () => Num(C2d(Tf([1], [1000, 50]), 0.02)), Soll: new[] { 1.999e-5 }, Tol: 1e-3, Boden: 0),
        new("rt.ctm.cruise.c2d.den", "https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/digCCRL.html",
            () => Den(C2d(Tf([1], [1000, 50]), 0.02)), Soll: new[] { 1, -0.9990 }),
    ];
}
