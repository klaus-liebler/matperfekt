using System.Numerics;
using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;
using static MatPerfekt.Tests.MatlabVergleichTests;
using CMatrix = MathNet.Numerics.LinearAlgebra.Matrix<System.Numerics.Complex>;
using CVector = MathNet.Numerics.LinearAlgebra.Vector<System.Numerics.Complex>;

namespace MatPerfekt.Tests;

// Technische Mechanik, Elektrotechnik, Physik, Verfahrenstechnik (Recherche: tests/beispielkatalog/recherche/mechanik_etechnik.md)
public partial class BeispielkatalogTests
{
    private const string QMCtmsSpeed = "https://ctms.engin.umich.edu/CTMS/index.php?example=MotorSpeed&section=SystemAnalysis",
        QMCtmsPos = "https://ctms.engin.umich.edu/CTMS/index.php?example=MotorPosition&section=SystemAnalysis",
        QMCtmsPend = "https://ctms.engin.umich.edu/CTMS/index.php?example=InvertedPendulum&section=SystemAnalysis",
        QMCtmsSusp = "https://ctms.engin.umich.edu/CTMS/index.php?example=Suspension&section=SystemModeling",
        QMCtmsIntro = "https://ctms.engin.umich.edu/CTMS/index.php?example=Introduction&section=SystemAnalysis",
        QMSwat = "https://lpsa.swarthmore.edu/MtrxVibe/EigApp/EigVib.html",
        QMMit2003 = "https://live.ocw.mit.edu/courses/2-003j-dynamics-and-control-i-fall-2007/e5dc255f7d9af9f0110d6ec569e0d2e1_matlab5.pdf",
        QMPsu = "https://www.me.psu.edu/chang/me370/freqs_modeshapes.pdf",
        QMSmdMw = "https://se.mathworks.com/content/dam/mathworks/mathworks-dot-com/academia/matlab-examples/docs/spring-mass-damper-publish.pdf",
        QMFreiburg = "https://aam.uni-freiburg.de/agba/lehre/ss21/ndgln/blattP2.pdf",
        QMGraz = "https://itp.tugraz.at/LV/sormann/NumPhysik/4_anfangswertprobleme/matlab/UebungsbeschreibungNEU.pdf",
        QMMitBeam = "https://web.mit.edu/course/3/3.11/www/modules/bdisp.pdf",
        QMPdx = "https://web.cecs.pdx.edu/%7Etymerski/ece241/Examples_Node_Mesh.pdf",
        QMZcuDc = "https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/nodal_analysis_DC.pdf",
        QMZcuAc = "https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/nodal_analysis_AC.pdf",
        QMZcuLoop = "https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/loop_analysis_AC.pdf",
        QMUtah = "https://my.ece.utah.edu/~ece2210/Notes_PhasorEx_.pdf",
        QMCooper = "https://barionleg.github.io/Doing-Physics-With-Matlab/mpDocs/Cac1.pdf",
        QMAsee = "https://strategy.asee.org/calculation-of-electric-quantities-in-three-phase-circuits-using-matlab.pdf",
        QMWiley = "https://catalogimages.wiley.com/images/db/pdf/0470822325.c07.pdf",
        QMPurdue = "https://math.purdue.edu/~brown00/ma266-s02-RLC.pdf",
        QMBrownRc = "https://www.cfm.brown.edu/people/dobrush/am33/Matlab/ch2/RC.html",
        QMUnibw = "https://www.unibw.de/eit_mathematik/lehre/praktikum_numerische-simulation/dynamischesysteme.pdf/@@download/file/DynamischeSysteme.pdf",
        QMChapra = "https://www.mathworks.com/matlabcentral/cody/problems/1846-free-fall-analytical-solution-chapra-2012-textbook-example-1-1",
        QMSat = "https://d-arora.github.io/Doing-Physics-With-Matlab/mpDocs/mecSatelliteA.htm",
        QMCornell = "https://www.cs.cornell.edu/%7Ebindel/class/cs3220-s11/hw/hw7.pdf",
        QMMit1607 = "https://ocw.mit.edu/courses/16-07-dynamics-fall-2009/ceb788d2ba280dfd34f890510c93b947_MIT16_07F09_lab1.pdf",
        QMHeat = "https://people.sc.fsu.edu/~jburkardt/classes/math1091_2020/heat_1d/heat_1d.pdf",
        QMBvp = "https://matlab.cheme.cmu.edu/2011/08/11/boundary-value-problem-in-heat-conduction",
        QMCstr = "https://www.mathworks.com/help/mpc/gs/cstr-model.html",
        QMBatch = "https://matlab.cheme.cmu.edu/2011/08/07/first-order-reversible-reaction-in-batch-reactor",
        QMCstrP = "https://matlab.cheme.cmu.edu/2011/11/13/control_cstr-m",
        QMTank = "https://www.mathworks.com/matlabcentral/cody/problems/57844-solve-an-ode-draining-tank";

    private const Herkunft QMNach = Herkunft.Nachgerechnet;

    private static Fall[] FaelleMechanik =>
    [
        // ---- A. Antriebe (CTMS) ----
        // Gleichstrommotor Drehzahl: ω/U = K/((Js+b)(Ls+R)+K²)
        new("mech.ctms.motorspeed.pole", QMCtmsSpeed, () => Pole(MechHilfe.MotorSpeed), Soll: new Complex[] { -2.0025, -9.9975 }, Von: QMNach, Art: Art.Menge),
        new("mech.ctms.motorspeed.dcgain", QMCtmsSpeed, () => DcGain(MechHilfe.MotorSpeed), Soll: 0.0999, Von: QMNach, Tol: 1e-3, Boden: 0),
        new("mech.ctms.motorspeed.settling", QMCtmsSpeed, () => StepInfo(MechHilfe.MotorSpeed).SettlingTime, Soll: 2.07, Tol: 5e-3, TolMatlab: 1e-4),
        new("mech.ctms.motorspeed.rise", QMCtmsSpeed, () => StepInfo(MechHilfe.MotorSpeed).RiseTime, Soll: 1.13, Von: QMNach, Tol: 1e-2, TolMatlab: 1e-4),
        // Motorposition, Einheitsrückführung; Nenner der Seite (4 Stellen) auf führende 1 normiert
        new("mech.ctms.motorpos.cl.den", QMCtmsPos, () => Den(Feedback(MechHilfe.MotorPos, 1)),
            Soll: new[] { 1, 1.291e-5 / 8.878e-12, 7.648e-4 / 8.878e-12, 0.0274 / 8.878e-12 }, Tol: 1e-3, TolMatlab: 1e-6),
        new("mech.ctms.motorpos.cl.pole", QMCtmsPos, () => Pole(Feedback(MechHilfe.MotorPos, 1)),
            Soll: new Complex[] { -1.45e6, new(-29.6, 35.3), new(-29.6, -35.3) }, Art: Art.Menge, Tol: 5e-3, TolMatlab: 1e-6),
        // damp: langsamstes Polpaar (kleinstes ωn) → [ζ ωn Zeitkonstante]
        new("mech.ctms.motorpos.cl.damp", QMCtmsPos, () =>
            {
                var d = Damp(Feedback(MechHilfe.MotorPos, 1)).OrderBy(x => x.Wn).First();
                return new[] { d.Zeta, d.Wn, d.TimeConstant };
            }, Soll: new[] { 0.643, 46.1, 3.38e-2 }, Tol: 2e-3, Boden: 0, TolMatlab: 1e-6),
        new("mech.ctms.motorpos.ol.pole", QMCtmsPos, () => Pole(MechHilfe.MotorPos), Soll: new Complex[] { 0, -59.2, -1.454e6 }, Von: QMNach, Art: Art.Menge, Tol: 1e-3, TolMatlab: 1e-6),
        // inverses Pendel: P_pend = (ml/q) s / (s³ + …)
        new("mech.ctms.pendel.num", QMCtmsPend, () => Num(MechHilfe.PendPend), Soll: new[] { 4.5455, 0 }),
        new("mech.ctms.pendel.den", QMCtmsPend, () => Den(MechHilfe.PendPend), Soll: new[] { 1, 0.1818, -31.18, -4.4545 }, Tol: 2e-4),
        new("mech.ctms.pendel.pole", QMCtmsPend, () => Pole(MechHilfe.PendPend), Soll: new Complex[] { 5.5651, -5.6041, -0.1428 }, Von: QMNach, Art: Art.Menge),
        new("mech.ctms.pendel.cart.pole", QMCtmsPend, () => Pole(MechHilfe.PendCart), Soll: new Complex[] { 0, 5.5651, -5.6041, -0.1428 }, Von: QMNach, Art: Art.Menge),
        // Busfederung: Seite nennt nur die Modellgleichungen
        new("mech.ctms.federung.den", QMCtmsSusp, () => Den(MechHilfe.SuspG1),
            Soll: new[] { 8e5, 3.8537e7, 1.480857e9, 1.3766e9, 4e10 }.Select(v => v / 8e5).ToArray(), Von: QMNach),
        new("mech.ctms.federung.num", QMCtmsSusp, () => Num(MechHilfe.SuspG1), Soll: new[] { 2820, 15020, 5e5 }.Select(v => v / 8e5).ToArray(), Von: QMNach, Boden: 0),
        new("mech.ctms.federung.pole", QMCtmsSusp, () => Pole(MechHilfe.SuspG1),
            Soll: new Complex[] { new(-23.976, 35.187), new(-23.976, -35.187), new(-0.1098, 5.2505), new(-0.1098, -5.2505) }, Von: QMNach, Art: Art.Menge),
        // Systeme 1. und 2. Ordnung
        new("mech.ctms.intro.pt1.pole", QMCtmsIntro, () => Pole(Tf([5], [10, 1])), Soll: new Complex[] { -0.1 }, Art: Art.Menge),
        new("mech.ctms.intro.pt1.dcgain", QMCtmsIntro, () => DcGain(Tf([5], [10, 1])), Soll: 5.0),
        new("mech.ctms.intro.pt2.pole", QMCtmsIntro, () => Pole(Tf([1], [1, 2, 5])), Soll: new Complex[] { new(-1, 2), new(-1, -2) }, Art: Art.Menge),
        new("mech.ctms.intro.zeta02.pole", QMCtmsIntro, () => Pole(Tf([100], [1, 4, 100])), Soll: new Complex[] { new(-2, 9.798), new(-2, -9.798) }, Von: QMNach, Art: Art.Menge),
        new("mech.ctms.intro.zeta02.overshoot", QMCtmsIntro, () => StepInfo(Tf([100], [1, 4, 100])).Overshoot, Soll: 52.7, Tol: 1e-3, TolMatlab: 2e-3),

        // ---- B. Schwingungen ----
        new("mech.swat.eig", QMSwat, () => Eig(MechHilfe.ASwat), Soll: new Complex[] { -3, -1 }, Art: Art.Menge),
        new("mech.swat.omega", QMSwat, () => Eig(MechHilfe.ASwat).Select(l => Math.Sqrt(-l.Real)).Order().ToArray(), Soll: new[] { 1, 1.7321 }),
        // Moden aufsteigend nach Eigenwert (−3, −1), Vorzeichen je Spalte frei
        new("mech.swat.moden", QMSwat, () => EigSym(MechHilfe.ASwat).V, Soll: M("0.7071 0.7071; -0.7071 0.7071"), Art: Art.Spalten),
        // Modalkoordinaten γ = inv(v)·x0, Betrag (Vorzeichen hängt an v)
        new("mech.swat.gamma", QMSwat, () => (Inv(EigSym(MechHilfe.ASwat).V) * Col(1, 0)).Map(Math.Abs), Soll: new[] { 0.71, 0.71 }, Tol: 1e-2, Boden: 0),
        new("mech.mit2003.zwei.eig", QMMit2003, () => Eig(M("3 -2; -2 3")), Soll: new Complex[] { 1, 5 }, Art: Art.Menge),
        new("mech.mit2003.vier.eig", QMMit2003, () => Eig(MechHilfe.AMit4), Soll: new Complex[] { 0.0878, 3.4858, 6.6702, 9.7562 }, Von: QMNach, Art: Art.Menge),
        new("mech.mit2003.vier.omega", QMMit2003, () => Eig(MechHilfe.AMit4).Select(l => Math.Sqrt(l.Real)).Order().ToArray(),
            Soll: new[] { 0.2963, 1.8670, 2.5827, 3.1235 }, Von: QMNach),
        new("mech.psu.omega", QMPsu, () => Eig(MechHilfe.APsu).Select(l => Math.Sqrt(l.Real)).Order().ToArray(), Soll: new[] { 7.6660, 11.0928 }, Von: QMNach, Tol: 2e-5),
        new("mech.psu.moden", QMPsu, () => MechHilfe.ModenSortiert(MechHilfe.APsu), Soll: M("0.8165 0.8165; 0.5774 -0.5774"), Art: Art.Spalten),
        // Einmassenschwinger ωn = 1, Wurzeln für ζ = 0, 1/√2, 1, 1.5 (ζ = 1 doppelt, numerisch leicht aufgespalten)
        new("mech.smd.zeta0", QMSmdMw, () => Eig(MechHilfe.Smd(0)), Soll: new Complex[] { new(0, 1), new(0, -1) }, Art: Art.Menge),
        new("mech.smd.zeta07", QMSmdMw, () => Eig(MechHilfe.Smd(1 / Math.Sqrt(2))), Soll: new Complex[] { new(-0.707, 0.707), new(-0.707, -0.707) }, Art: Art.Menge, Tol: 1e-3),
        new("mech.smd.zeta1", QMSmdMw, () => Eig(MechHilfe.Smd(1)), Soll: new Complex[] { -1, -1 }, Art: Art.Menge, Tol: 1e-6, TolMatlab: 1e-6),
        new("mech.smd.zeta15", QMSmdMw, () => Eig(MechHilfe.Smd(1.5)), Soll: new Complex[] { -0.382, -2.618 }, Art: Art.Menge, Tol: 1e-3),
        // ζ = 0, x0 = 1: x(24) = cos 24
        new("mech.smd.ode.x24", QMSmdMw, () => MechHilfe.Ende(Ode45((t, y) => [y[1], -y[0]], [0, 24], [1, 0], 1e-10, 1e-12)), Soll: Math.Cos(24),
            Von: QMNach, Tol: 1e-6, TolMatlab: 1e-6, Boden: 0),
        // gedämpftes Federpendel r = 0.1, D = 1, y0 = 0, v0 = 1
        new("mech.freiburg.omega", QMFreiburg, () => Math.Sqrt(1 - 0.1 * 0.1 / 4), Soll: 0.998749, Von: QMNach, Tol: 1e-6),
        new("mech.freiburg.y10", QMFreiburg, () => MechHilfe.FederPendel()[0], Soll: -0.32398, Von: QMNach, Tol: 5e-5, Boden: 0, TolMatlab: 1e-6),
        new("mech.freiburg.y100", QMFreiburg, () => MechHilfe.FederPendel()[1], Soll: -0.0041152, Von: QMNach, Tol: 5e-5, Boden: 0, TolMatlab: 1e-5),
        // Pendelperiode T = 4/ω·K(sin(φ0/2)), K per AGM-Schleife; ω = 1.2
        new("mech.graz.periode.lin", QMGraz, () => 2 * Math.PI / 1.2, Soll: 5.23599, Von: QMNach, Tol: 1e-5),
        new("mech.graz.periode.agm", QMGraz, () => new[] { 10.0, 45, 90, 150, 170 }.Select(MechHilfe.PeriodeAgm).ToArray(),
            Soll: new[] { 5.24597, 5.44529, 6.18025, 9.22688, 12.77247 }, Von: QMNach, Tol: 1e-5),
        new("mech.graz.periode.ode45", QMGraz, () => new[] { 45.0, 170 }.Select(MechHilfe.PeriodeOde).ToArray(),
            Soll: new[] { 5.44529, 12.77247 }, Von: QMNach, Tol: 1e-5, TolMatlab: 1e-6),

        // ---- C. Balken (statisch unbestimmt, Gleichungssystem statt Maple) ----
        // Quelle gerundet bzw. aus Maple mit Rundungsfehler: exakt Ra = 225/8 = 28.125, Rb = 93.75, c1 = −87.891, EI·y(15/4) = −164.79
        new("mech.mitbeam.lager", QMMitBeam, () => MechHilfe.Balken()[..3], Soll: new[] { 28.11, 93.78, 28.11 }, Tol: 1e-3, Boden: 0),
        new("mech.mitbeam.c", QMMitBeam, () => MechHilfe.Balken()[3..], Soll: new[] { -87.82, 0 }, Tol: 1e-3),
        new("mech.mitbeam.ymitte", QMMitBeam, () =>
            {
                var r = MechHilfe.Balken(); double x = 15.0 / 4;
                return r[0] * x * x * x / 6 - 10 * Math.Pow(x, 4) / 24 + r[3] * x + r[4];
            }, Soll: -164.7, Tol: 1e-3, Boden: 0),

        // ---- D. Netzwerkanalyse Gleichstrom ----
        new("mech.pdx.p2", QMPdx, () => Solve(Mat([1 / 3.0, -3 / 20.0, 7 / 30.0], [-1 / 12.0, 3 / 20.0, -1 / 15.0], [1, 0, -1]), Col(36, -18, 36)), Soll: new[] { 57.6, -78.4, 21.6 }, Von: QMNach, Tol: 1e-10),
        new("mech.zcu.dc.knoten", QMZcuDc, () => Solve(M("0.15 -0.1 -0.05; -0.1 0.145 -0.025; -0.05 -0.025 0.075"), Col(5, 0, 2)),
            Soll: new[] { 404.2857, 350.0000, 412.8571 }, Tol: 1e-6),

        // ---- E. Wechselstrom komplex ----
        new("mech.zcu.ac.knoten.u", QMZcuAc, () => MechHilfe.ZcuKnoten(), Soll: new[] { MechHilfe.P(7.1454, 22.80), MechHilfe.P(4.5867, 0.437), MechHilfe.P(1.8504, -72.4533) },
            Von: QMNach, Tol: 5e-4),
        new("mech.zcu.ac.knoten.u3.betrag", QMZcuAc, () => MechHilfe.ZcuKnoten()[2].Magnitude, Soll: 1.8504, Tol: 5e-5, Boden: 0),
        new("mech.zcu.ac.knoten.u3.phase", QMZcuAc, () => MechHilfe.Grad(MechHilfe.ZcuKnoten()[2]), Soll: -72.4533, Art: Art.Phase, Tol: 1e-6, Boden: 0),
        new("mech.zcu.ac.masche.i1", QMZcuLoop, () => MechHilfe.ZcuMasche()[0], Soll: MechHilfe.P(0.38771, 15.019), Tol: 5e-5, Boden: 0),
        new("mech.zcu.ac.masche.i2", QMZcuLoop, () => MechHilfe.ZcuMasche()[1], Soll: MechHilfe.P(0.23972, -65.741), Von: QMNach, Tol: 5e-5, Boden: 0),
        new("mech.zcu.ac.masche.uc", QMZcuLoop, () => { var i = MechHilfe.ZcuMasche(); return new Complex(0, -10) * (i[0] - i[1]); },
            Soll: MechHilfe.P(4.2183, -40.862), Tol: 5e-5, Boden: 0),
        // Reihen-RLC 2 kHz: Seite 6.326 mA (gerundet gerechnet), genau 6.3238 mA → Tol 1e-3
        new("mech.utah.rlc.betrag", QMUtah, () => MechHilfe.UtahRlc().Select(z => z.Magnitude).ToArray(),
            Soll: new[] { 6.326e-3, 3.163, 6.358, 1.259 }, Tol: 1e-3, Boden: 0),
        new("mech.utah.rlc.phase", QMUtah, () => MechHilfe.UtahRlc().Select(MechHilfe.Grad).ToArray(), Soll: new[] { -58.2, -58.2, 31.8, -148.2 }, Art: Art.Phase, Tol: 1e-3, Boden: 0),
        // Phasenschieber 1 kHz, R = 400 Ω: +40° über L (RL), −20° über C (RC)
        new("mech.utah.phasenschieber", QMUtah, () => new[] { 400 * Math.Tan(50 * Math.PI / 180) / (2 * Math.PI * 1000), Math.Tan(20 * Math.PI / 180) / (2 * Math.PI * 1000 * 400) },
            Soll: new[] { 75.9e-3, 0.145e-6 }, Tol: 2e-3, Boden: 0),
        new("mech.cooper.rlc.amplituden", QMCooper, () => MechHilfe.CooperRlc(), Soll: new[] { 7.20e-3, 7.20, 11.46, 4.53 }, Von: QMNach, Tol: 2e-3, Boden: 0),
        new("mech.cooper.rlc.phase", QMCooper, () => { var z = MechHilfe.CooperZ(); return -z.Phase / Math.PI; }, Soll: 0.244, Von: QMNach, Tol: 3e-3, Boden: 0),
        new("mech.cooper.rlc.f0", QMCooper, () => 1 / (2 * Math.PI * Math.Sqrt(10e-3 * 10e-9)), Soll: 15915.49, Von: QMNach, Tol: 1e-6),
        // Drehstrom Y-Y symmetrisch: Strom, Leitungs- und Lastspannung (Phase a)
        new("mech.asee.yy.spannungen", QMAsee, () => { var i = 110 / new Complex(15, 6); return new[] { i, i * new Complex(5, -2), i * new Complex(10, 8) }; },
            Soll: new[] { MechHilfe.P(6.809, -21.80), MechHilfe.P(36.667, -43.60), MechHilfe.P(87.196, 16.858) }, Von: QMNach, Tol: 2e-4, Boden: 0),
        new("mech.asee.yy.leistung", QMAsee, () =>
            {
                var i = 110 / new Complex(15, 6);
                var sl = 3 * i * new Complex(10, 8) * Complex.Conjugate(i);
                return new[] { sl.Magnitude, MechHilfe.Grad(sl), 3 * 110 * Complex.Conjugate(i).Magnitude, Math.Cos(sl.Phase) };
            }, Soll: new[] { 1781.1, 38.66, 2246.9, 0.781 }, Von: QMNach, Tol: 1e-3, Boden: 0),
        // Drehstrom unsymmetrisch (Yang & Lee 7.1): Sternpunkt frei, Leitung 0.6 Ω + 3.1835 mH
        new("mech.wiley.stroeme", QMWiley, () => MechHilfe.Drehstrom(false).I, Soll: new[] { MechHilfe.P(6.23, -33.05), MechHilfe.P(6.16, -153.19), MechHilfe.P(6.18, 87.43) },
            Tol: 1e-3, Boden: 0),
        new("mech.wiley.va", QMWiley, () => MechHilfe.Drehstrom(false).Va, Soll: MechHilfe.P(112.87, -2.15), Tol: 1e-4, Boden: 0),
        // mit Δ-Kompensation: Ia, Lastleistung, Blindleistung der Kondensatoren
        new("mech.wiley.komp.ia", QMWiley, () => MechHilfe.Drehstrom(true).I[0], Soll: MechHilfe.P(5.21, -2.40), Tol: 2e-3, Boden: 0),
        new("mech.wiley.komp.s", QMWiley, () => { var d = MechHilfe.Drehstrom(true); return new[] { d.SLast, d.SKomp }; },
            Soll: new[] { new Complex(1917.3, 1143.9), new Complex(0, -1143.9) }, Tol: 1e-4),

        // ---- F. Einschwingvorgänge ----
        // Q'' + 2Q' + 4Q = 10 cos ωt: max |Q| auf [10, 30], Sollwert = stationäre Amplitude (Rest des Einschwingens ~e^-10)
        new("mech.purdue.rlc.amplitude", QMPurdue, () => new[] { 1.0, 2, 4, 10, 20 }.Select(MechHilfe.RlcMax).ToArray(),
            Soll: new[] { 2.7735, 2.5, 0.69338, 0.10198, 0.025125 }, Von: QMNach, Tol: 3e-3, Boden: 0, TolMatlab: 1e-5),
        new("mech.purdue.rlc.freqresp", QMPurdue, () => Abs(Freqresp(Tf([10], [1, 2, 4]), [1, 2, 4, 10, 20])),
            Soll: new[] { 2.7735, 2.5, 0.69338, 0.10198, 0.025125 }, Von: QMNach, Tol: 1e-4, Boden: 0),
        new("mech.brown.rc.u06", QMBrownRc, () => MechHilfe.Ende(Ode45((t, u) => (12 - u) / 0.6, [0, 0.6], 0.0, 1e-10, 1e-12)), Soll: 7.585, Von: QMNach, Tol: 1e-4, TolMatlab: 1e-6),
        // x' = −10√x, x(0) = 4: x(t) = (2 − 5t)²
        new("mech.unibw.wurzel", QMUnibw, () => Ode45((t, x) => -10 * Math.Sqrt(x), [0, 0.2, 0.3], 4.0, 1e-10, 1e-12).Y[1..],
            Soll: new[] { 1, 0.25 }, Tol: 1e-6, Boden: 0, TolMatlab: 1e-6),

        // ---- G. Physik ----
        new("mech.chapra.v", QMChapra, () => Ode45((t, v) => 9.81 - 0.25 / 68.1 * v * v, Arange(0, 12, 2), 0.0, 1e-10, 1e-12).Y[1..],
            Soll: new[] { 18.7292, 33.1118, 42.0762, 46.9575, 49.4214, 50.6175 }, Von: QMNach, Tol: 5e-6, TolMatlab: 1e-7),
        new("mech.chapra.vterm", QMChapra, () => Math.Sqrt(9.81 * 68.1 / 0.25), Soll: 51.6938, Von: QMNach, Tol: 2e-6),
        // Satellit GM = 1, vy0 = 1.1: Energie nach 10 Zeiteinheiten, Umlaufzeit aus dem Nulldurchgang von y
        new("mech.sat.energie", QMSat, () => MechHilfe.Orbit(1, 1, 1.1, 10).E, Soll: -0.395, Von: QMNach, Tol: 1e-6, Boden: 0, TolMatlab: 1e-6),
        new("mech.sat.periode", QMSat, () => MechHilfe.Orbit(1, 1, 1.1, 10).T, Soll: 8.948, Von: QMNach, Tol: 1e-4, TolMatlab: 1e-6),
        new("mech.cornell.kepler.h", QMCornell, () => MechHilfe.Kepler(), Soll: -0.578125, Von: QMNach, Tol: 1e-6, Boden: 0, TolMatlab: 1e-6),
        new("mech.cornell.steif", QMCornell, () => MechHilfe.Ende(Ode15s((t, y) => -1e4 * (y - Math.Sin(t)) + Math.Cos(t), [0, 2], 0.0, 1e-6, 1e-9)),
            Soll: Math.Sin(2), Tol: 1e-5, TolMatlab: 1e-5),
        // Objekt A: μ = 11472, Start im Apozentrum (10, 0) mit (0, 20)
        new("mech.mit1607.a.periode", QMMit1607, () => MechHilfe.Orbit(11472, 10, 20, 1).T, Soll: 0.8742, Von: QMNach, Tol: 1e-4, Boden: 0, TolMatlab: 1e-6),
        // explizites FD-Verfahren, k = 1/9, nx = 21, dt = 0.01; Ränder aus der exakten Lösung 3 sin(3x) e^-t.
        // FD-Fehler bei dx = 0.15 etwa 1.7 % → Tol 2e-2
        new("mech.heat.u15", QMHeat, () => MechHilfe.Waermeleitung(), Soll: 3 * Math.Sin(4.5) / Math.E, Von: QMNach, Tol: 2e-2, Boden: 0),
        // stationär T'' = 0 als FD-System: linear 100 + 20x
        new("mech.bvp.fd", QMBvp, () => MechHilfe.RandwertFd(), Soll: Linspace(0, 5, 10).Select(x => 100 + 20 * x).ToArray(), Tol: 1e-10),

        // ---- H. Verfahrenstechnik ----
        new("mech.cstr.eig", QMCstr, () => Eig(M("-5 -0.3427; 47.68 2.785")), Soll: new Complex[] { new(-1.1075, 1.0901), new(-1.1075, -1.0901) }, Von: QMNach, Art: Art.Menge),
        new("mech.batch.ca5", QMBatch, () => Ode45((t, c) => [-c[0] + 0.5 * c[1], c[0] - 0.5 * c[1]], [0, 5], [1, 0], 1e-10, 1e-12).Y.GetColumn(0)[^1],
            Soll: 0.33370, Von: QMNach, Tol: 5e-5, Boden: 0, TolMatlab: 1e-6),
        new("mech.cstrp.stationaer", QMCstrP, () => MechHilfe.Ende(Ode45((t, c) => 20.0 / 100 * (2 - c) - 0.1 * c, [0, 100], 0.0, 1e-10, 1e-12)),
            Soll: 1.3333, Von: QMNach, Tol: 5e-5, TolMatlab: 1e-6),
        // Torricelli, eigene Zahlen (D = 1, Do = 0.05, Cd = 0.6, h0 = 2 → h = 0.5): dt/dh integrieren statt Event
        new("mech.tank.zeit", QMTank, () => MechHilfe.Ende(Ode45((h, t) => -400 / (0.6 * Math.Sqrt(2 * 9.81 * h)), [2, 0.5], 0.0, 1e-10, 1e-12)),
            Soll: 400 / 0.6 * Math.Sqrt(2 / 9.81) * (Math.Sqrt(2) - Math.Sqrt(0.5)), Von: QMNach, Tol: 1e-7, TolMatlab: 1e-6),
    ];

    private static class MechHilfe
    {
        public static Tf MotorSpeed => Tf([0.01], Conv([0.01, 0.1], [0.5, 1]).Zip(new[] { 0, 0, 1e-4 }, (a, b) => a + b).ToArray());

        public static Tf MotorPos
        {
            get
            {
                double J = 3.2284e-6, b = 3.5077e-6, K = 0.0274, R = 4, L = 2.75e-6;
                var d = Conv([J, b], [L, R]); d[2] += K * K;
                return Tf([K], [.. d, 0]);
            }
        }

        private const double Mw = 0.5, mp = 0.2, bw = 0.1, Ip = 0.006, gp = 9.8, lp = 0.3;
        private static double Q => (Mw + mp) * (Ip + mp * lp * lp) - (mp * lp) * (mp * lp);
        public static Tf PendPend => Tf([mp * lp / Q, 0], [1, bw * (Ip + mp * lp * lp) / Q, -(Mw + mp) * mp * gp * lp / Q, -bw * mp * gp * lp / Q]);
        public static Tf PendCart => Tf([(Ip + mp * lp * lp) / Q, 0, -mp * gp * lp / Q],
            [1, bw * (Ip + mp * lp * lp) / Q, -(Mw + mp) * mp * gp * lp / Q, -bw * mp * gp * lp / Q, 0]);

        public static Tf SuspG1
        {
            get
            {
                double m1 = 2500, m2 = 320, k1 = 80000, k2 = 500000, b1 = 350, b2 = 15020;
                var a = Conv([m1, b1, k1], [m2, b1 + b2, k1 + k2]);
                var c = Conv([b1, k1], [b1, k1]);
                var den = a.Select((v, i) => i < 2 ? v : v - c[i - 2]).ToArray();
                return Tf([m1 + m2, b2, k2], den);
            }
        }

        public static Matrix ASwat => M("-2 1; 1 -2");
        public static Matrix AMit4 => M("8 -2 -5 0; -1 5.5 -1.5 -3; -1.6666666666666667 -1 4 -1.3333333333333333; 0 -1.5 -1 2.5");
        public static Matrix APsu => Inv(Diag(11, 22)) * M("1000 -500; -500 2000");
        public static Matrix Smd(double zeta) => M($"0 1; -1 {(-2 * zeta).ToString("R", System.Globalization.CultureInfo.InvariantCulture)}");

        /// <summary>Eigenvektoren (reell) aufsteigend nach Eigenwert</summary>
        public static Matrix ModenSortiert(Matrix a)
        {
            var (v, d) = EigVectors(a);
            var idx = Enumerable.Range(0, a.Rows).OrderBy(i => d[i, i].Real).ToArray();
            var r = new Matrix(a.Rows, a.Cols);
            for (int j = 0; j < idx.Length; j++) for (int i = 0; i < a.Rows; i++) r[i, j] = v[i, idx[j]].Real;
            return r;
        }

        public static double Ende((double[] T, double[] Y) r) => r.Y[^1];
        public static double Ende((double[] T, Matrix Y) r) => r.Y[r.Y.Rows - 1, 0];

        public static double[] FederPendel()
        {
            var r = Ode45((t, y) => [y[1], -0.1 * y[1] - y[0]], [0, 10, 100], [0, 1], 1e-10, 1e-12);
            return [r.Y[1, 0], r.Y[2, 0]];
        }

        /// <summary>T = 4/ω·K(k), k = sin(φ0/2), K = π/(2·AGM(1, √(1−k²)))</summary>
        public static double PeriodeAgm(double grad)
        {
            double k = Math.Sin(grad * Math.PI / 360), a = 1, b = Math.Sqrt(1 - k * k);
            while (Math.Abs(a - b) > 1e-15 * a) { double an = (a + b) / 2; b = Math.Sqrt(a * b); a = an; }
            return 4 / 1.2 * Math.PI / (2 * a);
        }

        /// <summary>Viertelperiode = erster Nulldurchgang von φ (dort φ'' = 0, lineare Interpolation genau)</summary>
        public static double PeriodeOde(double grad)
        {
            var (t, y) = Ode45((t, y) => [y[1], -1.44 * Math.Sin(y[0])], Linspace(0, 4, 4001), [grad * Math.PI / 180, 0], 1e-10, 1e-12);
            return 4 * Nulldurchgang(t, y.GetColumn(0), -1, 0);
        }

        /// <summary>erster Vorzeichenwechsel von y nach tmin in Richtung (+1 aufwärts, −1 abwärts), linear interpoliert</summary>
        public static double Nulldurchgang(double[] t, double[] y, int richtung, double tmin)
        {
            for (int k = 1; k < t.Length; k++)
                if (t[k - 1] >= tmin && richtung * y[k - 1] < 0 && richtung * y[k] >= 0)
                    return t[k - 1] - y[k - 1] * (t[k] - t[k - 1]) / (y[k] - y[k - 1]);
            return double.NaN;
        }

        /// <summary>Durchlaufträger L = 15, Lager 0/7.5/15, w = −10: [Ra Rb Rc c1 c2] aus EI·y = Ra x³/6 + Rb⟨x−7.5⟩³/6 + w x⁴/24 + c1 x + c2</summary>
        public static double[] Balken()
        {
            // Zahlen ohne Kultur formatieren: mit deutscher Einstellung würde aus 70.3125 sonst "70,3125" (zwei Werte)
            var A = M(FormattableString.Invariant($"1 1 1 0 0; 0 7.5 15 0 0; 0 0 0 0 1; {7.5 * 7.5 * 7.5 / 6} 0 0 7.5 1; {15.0 * 15 * 15 / 6} {7.5 * 7.5 * 7.5 / 6} 0 15 1"));
            var b = Col(150, 10 * 15 * 7.5, 0, 10 * Math.Pow(7.5, 4) / 24, 10 * Math.Pow(15, 4) / 24);
            var x = Solve(A, b);
            return Enumerable.Range(0, 5).Select(i => x[i, 0]).ToArray();
        }

        public static Complex P(double betrag, double grad) => Complex.FromPolarCoordinates(betrag, grad * Math.PI / 180);
        public static double Grad(Complex z) => z.Phase * 180 / Math.PI;

        private static Complex[] Loese(Complex[,] a, params Complex[] b) => CMatrix.Build.DenseOfArray(a).Solve(CVector.Build.DenseOfArray(b)).ToArray();

        public static Complex[] ZcuKnoten() => Loese(new Complex[,]
        {
            { new(0.05, -0.0225), new(0, 0.025), new(0, -0.0025) },
            { new(0, 0.025), new(0.01, -0.0375), new(0, 0.0125) },
            { new(0, -0.0025), new(0, 0.0125), new(0.02, -0.01) },
        }, P(0.4, 15), 0, 0);

        public static Complex[] ZcuMasche() => Loese(new Complex[,]
        {
            { new(10, -7.5), new(-6, 5) },
            { new(-6, 5), new(16, 3) },
        }, 5, -P(2, 75));

        /// <summary>Reihen-RLC 2 kHz: [I UR UL UC]</summary>
        public static Complex[] UtahRlc()
        {
            double w = 2 * Math.PI * 2000;
            Complex zr = 500, zl = new(0, w * 80e-3), zc = new(0, -1 / (w * 0.4e-6));
            var i = 6 / (zr + zl + zc);
            return [i, i * zr, i * zl, i * zc];
        }

        public static Complex CooperZ()
        {
            double w = 2 * Math.PI * 10e3;
            return new Complex(1000, w * 10e-3 - 1 / (w * 10e-9));
        }

        /// <summary>Scheitelwerte [Î ÛR ÛC ÛL] bei Û = 10 V</summary>
        public static double[] CooperRlc()
        {
            double w = 2 * Math.PI * 10e3, i = 10 / CooperZ().Magnitude;
            return [i, i * 1000, i / (w * 10e-9), i * w * 10e-3];
        }

        /// <summary>Knotengleichungen: Lastklemmen a, b, c und freier Sternpunkt; Quellen 120 V eff, 60 Hz</summary>
        public static (Complex[] I, Complex Va, Complex SLast, Complex SKomp) Drehstrom(bool kompensiert)
        {
            double w = 2 * Math.PI * 60;
            Complex[] vp = [P(120, 0), P(120, -120), P(120, 120)];
            Complex zl = new(0.6, w * 3.1835e-3);
            Complex[] z = [new(16, w * 29.18e-3), new(14, w * 23.87e-3), new(17, w * 21.22e-3)];
            var (cp, cq, cc) = (new[] { 0, 1, 2 }, new[] { 1, 2, 0 }, new[] { 29.62e-6, 23.48e-6, 21.34e-6 });
            var y = new Complex[4, 4];
            var b = new Complex[4];
            for (int k = 0; k < 3; k++)
            {
                y[k, k] += 1 / zl + 1 / z[k]; b[k] = vp[k] / zl;
                y[k, 3] -= 1 / z[k]; y[3, k] -= 1 / z[k]; y[3, 3] += 1 / z[k];
            }
            if (kompensiert)
                for (int m = 0; m < 3; m++)
                {
                    Complex yc = new(0, w * cc[m]); int p = cp[m], q = cq[m];
                    y[p, p] += yc; y[q, q] += yc; y[p, q] -= yc; y[q, p] -= yc;
                }
            var v = Loese(y, b);
            var i = Enumerable.Range(0, 3).Select(k => (vp[k] - v[k]) / zl).ToArray();
            Complex sl = 0, sc = 0;
            for (int k = 0; k < 3; k++) { var u = v[k] - v[3]; sl += u * Complex.Conjugate(u / z[k]); }
            if (kompensiert)
                for (int m = 0; m < 3; m++) { var u = v[cp[m]] - v[cq[m]]; sc += u * Complex.Conjugate(u * new Complex(0, w * cc[m])); }
            return (i, v[0], sl, sc);
        }

        public static double RlcMax(double om)
        {
            var (t, y) = Ode45((t, q) => [q[1], 10 * Math.Cos(om * t) - 2 * q[1] - 4 * q[0]], Linspace(0, 30, 30001), [0, 0], 1e-10, 1e-12);
            double m = 0;
            for (int k = 0; k < t.Length; k++) if (t[k] >= 10) m = Math.Max(m, Math.Abs(y[k, 0]));
            return m;
        }

        /// <summary>Kepler-Bahn mit Start (r0, 0), Geschwindigkeit (0, v0): Energie am Ende und Umlaufzeit (y wechselt nach der Hälfte von − nach +)</summary>
        public static (double E, double T) Orbit(double mu, double r0, double v0, double tEnde)
        {
            var (t, y) = Ode45((t, s) =>
            {
                double r3 = Math.Pow(s[0] * s[0] + s[1] * s[1], 1.5);
                return [s[2], s[3], -mu * s[0] / r3, -mu * s[1] / r3];
            }, Linspace(0, tEnde, 10001), [r0, 0, 0, v0], 1e-10, 1e-12);
            int n = t.Length - 1;
            double e = (y[n, 2] * y[n, 2] + y[n, 3] * y[n, 3]) / 2 - mu / Math.Sqrt(y[n, 0] * y[n, 0] + y[n, 1] * y[n, 1]);
            var yy = y.GetColumn(1);
            double halb = Nulldurchgang(t, yy, -1, 0);
            return (e, Nulldurchgang(t, yy, 1, halb));
        }

        /// <summary>V = −1/r − α/(2r³), α = 0.01: Hamilton-Funktion bei t = 100</summary>
        public static double Kepler()
        {
            const double al = 0.01;
            var (_, y) = Ode45((t, s) =>
            {
                double r = Math.Sqrt(s[0] * s[0] + s[1] * s[1]), f = 1 / (r * r * r) + 1.5 * al / Math.Pow(r, 5);
                return [s[2], s[3], -f * s[0], -f * s[1]];
            }, [0, 100], [0.4, 0, 0, 2], 1e-10, 1e-12);
            int n = y.Rows - 1;
            double rr = Math.Sqrt(y[n, 0] * y[n, 0] + y[n, 1] * y[n, 1]);
            return (y[n, 2] * y[n, 2] + y[n, 3] * y[n, 3]) / 2 - 1 / rr - al / (2 * rr * rr * rr);
        }

        public static double Waermeleitung()
        {
            const double k = 1.0 / 9, dt = 0.01;
            var x = Linspace(0, 3, 21);
            double dx = x[1] - x[0];
            var u = x.Select(v => 3 * Math.Sin(3 * v)).ToArray();
            for (int n = 1; n <= 100; n++)
            {
                var neu = (double[])u.Clone();
                for (int i = 1; i < 20; i++) neu[i] = u[i] + k * dt / (dx * dx) * (u[i - 1] - 2 * u[i] + u[i + 1]);
                neu[0] = 0; neu[20] = 3 * Math.Sin(9) * Math.Exp(-n * dt);
                u = neu;
            }
            return u[10];
        }

        public static double[] RandwertFd()
        {
            const int n = 8; // innere Punkte von 10
            var a = new Matrix(n, n); var b = new Matrix(n, 1);
            for (int i = 0; i < n; i++) { a[i, i] = -2; if (i > 0) a[i, i - 1] = 1; if (i < n - 1) a[i, i + 1] = 1; }
            b[0, 0] = -100; b[n - 1, 0] = -200;
            var t = Solve(a, b);
            return [100, .. Enumerable.Range(0, n).Select(i => t[i, 0]), 200];
        }
    }
}
