// Modellprädiktive Regelung wie mpc der Model Predictive Control Toolbox (Eingrößenfall): Gütemaß über den
// Prädiktionshorizont, Beschränkungen von Stellgröße, Stellgrößenänderung und (weich) Regelgröße, je Abtastschritt
// ein quadratisches Programm. Rechenkern MpcCore (gemeinsam mit dem Block „MPC-Regler“).
#nullable disable
using System;
using System.Linq;
using MatPerfekt.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Verlauf einer Simulation des geschlossenen Kreises mit Mpc.Sim.</summary>
    public sealed record MpcSimResult(double[] T, double[] Y, double[] U, double[] R)
    {
        /// <summary>Größte Überschreitung des Sollwerts (0, wenn y nie über r liegt).</summary>
        public double Overshoot => Y.Zip(R, (y, r) => y - r).DefaultIfEmpty(0).Max() is var o && o > 0 ? o : 0;
    }

    /// <summary>
    /// Modellprädiktiver Regler für eine Strecke mit einem Eingang und einem Ausgang, wie mpc(plant, Ts, p, m).
    /// Minimiert in jedem Schritt Σ (wy·(y − r))² + Σ (wΔu·Δu)² + Σ (wu·u)² über p Schritte mit m freien Änderungen Δu
    /// (danach hält u), unter UMin ≤ u ≤ UMax, DuMin ≤ Δu ≤ DuMax (hart) und YMin ≤ y ≤ YMax (weich). Zustand und eine
    /// konstante Ausgangsstörung schätzt ein Kalman-Filter wie in der Toolbox; so regelt der MPC ohne bleibende Abweichung.
    /// Zeitkontinuierliche Strecken werden mit Ts diskretisiert (Halteglied), eine Totzeit wird zu Verzögerungsschritten.
    /// </summary>
    public sealed class Mpc
    {
        private readonly MpcCore core;
        /// <summary>Zeitdiskretes Modell, mit dem der Regler vorhersagt.</summary>
        public Ss Model { get; }
        public double Ts => core.Ts;

        public Mpc(Lti plant, double ts, int predictionHorizon = 10, int controlHorizon = 2)
        {
            if (plant == null) throw new ArgumentNullException(nameof(plant));
            if (!(ts > 0)) throw new ArgumentException("Mpc: Abtastzeit muss größer als 0 sein");
            Lti d;
            if (plant.IsDiscrete)
            {
                if (Math.Abs(plant.Ts - ts) > 1e-12 * ts) throw new ArgumentException($"Mpc: Die Strecke hat die Abtastzeit {Script.Num(plant.Ts)} s, der Regler {Script.Num(ts)} s");
                d = plant;
            }
            else d = Script.C2d(plant, ts);
            var s = d.ToSs().Siso("Mpc");
            if (s.D[0, 0] != 0) throw new ArgumentException("Mpc: Die Strecke darf keinen Durchgriff haben (D = 0), sonst hängt y[k] von u[k] ab");
            if (s.A.Rows == 0) throw new ArgumentException("Mpc: Die Strecke ist eine reine Verstärkung; sie braucht mindestens einen Zustand");
            Model = s;
            int n = s.A.Rows;
            var a = new double[n, n]; var b = new double[n]; var c = new double[n];
            for (int i = 0; i < n; i++) { for (int j = 0; j < n; j++) a[i, j] = s.A[i, j]; b[i] = s.B[i, 0]; c[i] = s.C[0, i]; }
            core = new MpcCore(a, b, c, ts, predictionHorizon, controlHorizon);
        }

        /// <summary>Prädiktionshorizont p (Schritte).</summary>
        public int PredictionHorizon { get => core.P; set => core.SetHorizons(value, Math.Min(core.M, value)); }
        /// <summary>Stellhorizont m (Anzahl freier Stellgrößenänderungen, 1 … p).</summary>
        public int ControlHorizon { get => core.M; set => core.SetHorizons(core.P, value); }
        /// <summary>Gewicht der Regelabweichung (Standard 1).</summary>
        public double OutputWeight { get => core.WeightY; set => core.WeightY = Check(value, "OutputWeight"); }
        /// <summary>Gewicht der Stellgrößenänderung Δu (Standard 0,1): größer = ruhiger, langsamer.</summary>
        public double RateWeight { get => core.WeightDu; set => core.WeightDu = Check(value, "RateWeight"); }
        /// <summary>Gewicht der Stellgröße selbst (Standard 0; > 0 verursacht eine bleibende Abweichung).</summary>
        public double InputWeight { get => core.WeightU; set => core.WeightU = Check(value, "InputWeight"); }
        public double UMin { get => core.UMin; set => core.UMin = value; }
        public double UMax { get => core.UMax; set => core.UMax = value; }
        public double DuMin { get => core.DuMin; set => core.DuMin = value; }
        public double DuMax { get => core.DuMax; set => core.DuMax = value; }
        /// <summary>Weiche Grenzen der Regelgröße: dürfen verletzt werden, wenn es nicht anders geht, kosten dann aber viel.</summary>
        public double YMin { get => core.YMin; set => core.YMin = value; }
        public double YMax { get => core.YMax; set => core.YMax = value; }
        /// <summary>Gewicht der Verletzung von YMin/YMax (Standard 1e5).</summary>
        public double SoftWeight { get => core.SoftWeight; set => core.SoftWeight = value > 0 ? value : throw new ArgumentException("Mpc: SoftWeight muss > 0 sein"); }

        /// <summary>Letzte Stellgröße u[k].</summary>
        public double U => core.U;
        /// <summary>Vorhergesagte Regelgröße y[k+1] … y[k+p] des letzten Schritts.</summary>
        public double[] PredictedY => (double[])core.PredictedY.Clone();
        /// <summary>Geplante Stellgrößen u[k] … u[k+p−1] des letzten Schritts (nur u[k] wird ausgegeben).</summary>
        public double[] PlannedU => (double[])core.PlannedU.Clone();
        /// <summary>Geschätzter Streckenzustand x̂[k|k].</summary>
        public double[] State => (double[])core.State.Clone();
        /// <summary>Wert des Gütemaßes im letzten Schritt.</summary>
        public double Cost => core.Cost;
        /// <summary>1: optimal, −2: Beschränkungen von u und Δu widersprechen sich (u so nah wie möglich an den Grenzen).</summary>
        public int Status => core.Status;
        /// <summary>true, wenn die Schätzung eine Ausgangsstörung enthält (nicht bei integrierender Strecke).</summary>
        public bool DisturbanceModel => core.DisturbanceModel;

        /// <summary>Ein Regelschritt wie mpcmove: Messung ym, Sollwert r; gibt u[k] zurück.</summary>
        public double Move(double ym, double r) => core.Move(ym, r);
        /// <summary>Mit bekanntem Sollwertverlauf r[k+1] … r[k+p] (Vorausschau; ein kürzeres Feld hält den letzten Wert).</summary>
        public double Move(double ym, double[] r) => core.Move(ym, r ?? throw new ArgumentNullException(nameof(r)));
        /// <summary>Schätzung zurücksetzen; u0 ist die zuletzt ausgegebene Stellgröße.</summary>
        public void Reset(double u0 = 0) => core.Reset(u0);

        /// <summary>
        /// Geschlossener Kreis bis tEnd mit Sollwert r(t) (wie sim(mpcobj, …)). Ohne plant regelt der MPC sein eigenes
        /// Modell; mit plant eine andere (wirkliche) Strecke. disturbance(t) addiert sich zum Ausgang der Strecke.
        /// preview: der Regler kennt den Sollwert über den Horizont im Voraus. Setzt den Regler vorher zurück.
        /// </summary>
        public MpcSimResult Sim(double tEnd, Func<double, double> reference, Lti plant = null, Func<double, double> disturbance = null, bool preview = false)
        {
            if (reference == null) throw new ArgumentNullException(nameof(reference));
            if (!(tEnd > 0)) throw new ArgumentException("Mpc.Sim: tEnd muss größer als 0 sein");
            var p = plant == null ? Model : (plant.IsDiscrete ? plant : Script.C2d(plant, Ts)).ToSs().Siso("Mpc.Sim");
            if (Math.Abs(p.Ts - Ts) > 1e-12 * Ts) throw new ArgumentException("Mpc.Sim: Die Strecke hat eine andere Abtastzeit als der Regler");
            int steps = (int)Math.Floor(tEnd / Ts + 1e-9) + 1, n = p.A.Rows;
            var x = new double[n];
            double[] T = new double[steps], Y = new double[steps], U = new double[steps], R = new double[steps];
            Reset();
            for (int k = 0; k < steps; k++)
            {
                double t = k * Ts, y = 0;
                for (int i = 0; i < n; i++) y += p.C[0, i] * x[i];
                if (disturbance != null) y += disturbance(t);
                double r = reference(t);
                double u = preview ? Move(y, Enumerable.Range(1, PredictionHorizon).Select(i => reference(t + i * Ts)).ToArray()) : Move(y, r);
                y += p.D[0, 0] * u;
                T[k] = t; Y[k] = y; U[k] = u; R[k] = r;
                var xn = new double[n];
                for (int i = 0; i < n; i++) { double s = p.B[i, 0] * u; for (int j = 0; j < n; j++) s += p.A[i, j] * x[j]; xn[i] = s; }
                x = xn;
            }
            return new MpcSimResult(T, Y, U, R);
        }
        /// <summary>Wie Sim mit konstantem Sollwert r.</summary>
        public MpcSimResult Sim(double tEnd, double r, Lti plant = null) => Sim(tEnd, _ => r, plant);

        private static double Check(double v, string name) => v >= 0 && double.IsFinite(v) ? v : throw new ArgumentException($"Mpc: {name} muss ≥ 0 sein");

        public override string ToString() =>
            $"MPC-Regler, Ts = {Script.Num(Ts)} s, p = {PredictionHorizon}, m = {ControlHorizon}\n" +
            $"  Gewichte: y {Script.Num(OutputWeight)}, Δu {Script.Num(RateWeight)}, u {Script.Num(InputWeight)}\n" +
            $"  u ∈ [{Script.Num(UMin)}, {Script.Num(UMax)}], Δu ∈ [{Script.Num(DuMin)}, {Script.Num(DuMax)}], y ∈ [{Script.Num(YMin)}, {Script.Num(YMax)}] (weich)";
    }
}
