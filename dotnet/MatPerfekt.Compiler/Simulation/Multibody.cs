// Mehrkörpersysteme in 3D (wie Simscape Multibody, Teilmenge): Welt, starre Verschiebung/Drehung, Körper (Quader,
// Zylinder, Kugel), Dreh- und Schubgelenk, Lagesensor, äußere Kraft. Die Blöcke haben Rahmen-Anschlüsse (Domäne
// „Rahmen“); eine Linie zwischen zwei Rahmen-Anschlüssen macht sie zu einem Koordinatensystem.
//
// Vor dem Lauf wird jeder Baum, der an einer Welt hängt, zu einem Block (MultibodyBlock) mit Gelenkkoordinaten als
// Zuständen: q und q̇ je Gelenk. Die Bewegungsgleichung H(q)·q̈ = τ − C(q, q̇) entsteht mit den Verfahren von
// Featherstone (Rigid Body Dynamics Algorithms, 2008) in räumlichen Vektoren (6D, erst Drehung, dann Verschiebung):
// C mit dem rekursiven Newton-Euler-Verfahren (RNEA), H mit dem Composite-Rigid-Body-Verfahren (CRBA). Das ist eine
// gewöhnliche Differentialgleichung; jeder Solver des Simulators rechnet sie. Geschlossene Ketten (Viergelenk) gehen
// noch nicht: sie bräuchten Zwangsbedingungen.
//
// Gelenke drehen bzw. schieben um bzw. längs der z-Achse ihres Basisrahmens B (wie in Simscape); der Folgerahmen F
// fällt bei q = 0 mit B zusammen. Eingang Moment bzw. Kraft (nicht angeschlossen: 0), Ausgänge q und q̇, dazu Feder und
// Dämpfer im Gelenk. Für die 3D-Ansicht liefert der Block Lage und Drehung jedes Körpers an einen verborgenen Scope.
namespace MatPerfekt.Simulation;

/// <summary>Räumliche Vektoren nach Featherstone: Bewegung (ω, v), Kraft (n, f), Transformationen als 6×6-Matrizen</summary>
internal static class Spatial
{
    public static double[] Skew(double[] r) => [0, -r[2], r[1], r[2], 0, -r[0], -r[1], r[0], 0];
    public static double[] Mul3(double[] a, double[] b)
    {
        var c = new double[9];
        for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) { double s = 0; for (int k = 0; k < 3; k++) s += a[i * 3 + k] * b[k * 3 + j]; c[i * 3 + j] = s; }
        return c;
    }
    public static double[] T3(double[] a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
    public static double[] Mv3(double[] a, double[] v) => [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2]];
    public static double[] Add3(double[] a, double[] b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    public static readonly double[] I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

    /// <summary>Koordinatenwechsel eines Rahmens, der um θ um die Achse a gedreht ist: E = R(a, θ)ᵀ (Rodrigues)</summary>
    public static double[] Rot(double[] axis, double theta)
    {
        var n = Math.Sqrt(axis[0] * axis[0] + axis[1] * axis[1] + axis[2] * axis[2]);
        if (!(n > 0)) throw new Exception("Drehachse darf nicht [0 0 0] sein");
        double x = axis[0] / n, y = axis[1] / n, z = axis[2] / n, c = Math.Cos(theta), s = Math.Sin(theta), t = 1 - c;
        double[] r = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
        return T3(r);
    }

    /// <summary>Bewegungstransformation von A nach B: B liegt bei r (in A), E wandelt A- in B-Koordinaten</summary>
    public static double[] X(double[] e, double[] r)
    {
        var m = new double[36];
        var erx = Mul3(e, Skew(r));
        for (int i = 0; i < 3; i++)
            for (int j = 0; j < 3; j++)
            {
                m[i * 6 + j] = e[i * 3 + j];
                m[(i + 3) * 6 + j + 3] = e[i * 3 + j];
                m[(i + 3) * 6 + j] = -erx[i * 3 + j];
            }
        return m;
    }
    public static double[] Mul(double[] a, double[] b)
    {
        var c = new double[36];
        for (int i = 0; i < 6; i++) for (int k = 0; k < 6; k++) { var v = a[i * 6 + k]; if (v == 0) continue; for (int j = 0; j < 6; j++) c[i * 6 + j] += v * b[k * 6 + j]; }
        return c;
    }
    public static double[] T(double[] a) { var t = new double[36]; for (int i = 0; i < 6; i++) for (int j = 0; j < 6; j++) t[j * 6 + i] = a[i * 6 + j]; return t; }
    public static double[] Mv(double[] a, double[] v) { var r = new double[6]; for (int i = 0; i < 6; i++) { double s = 0; for (int j = 0; j < 6; j++) s += a[i * 6 + j] * v[j]; r[i] = s; } return r; }
    public static double[] MTv(double[] a, double[] v) { var r = new double[6]; for (int i = 0; i < 6; i++) { double s = 0; for (int j = 0; j < 6; j++) s += a[j * 6 + i] * v[j]; r[i] = s; } return r; }
    public static double[] Add(double[] a, double[] b) { var r = new double[a.Length]; for (int i = 0; i < a.Length; i++) r[i] = a[i] + b[i]; return r; }
    public static double Dot(double[] a, double[] b) { double s = 0; for (int i = 0; i < a.Length; i++) s += a[i] * b[i]; return s; }
    /// <summary>Kreuzprodukt für Bewegungen: v ×ₘ m</summary>
    public static double[] CrossM(double[] v, double[] m)
    {
        double[] w = [v[0], v[1], v[2]], u = [v[3], v[4], v[5]], a = [m[0], m[1], m[2]], b = [m[3], m[4], m[5]];
        var x = Cross(w, a); var y = Add3(Cross(w, b), Cross(u, a));
        return [x[0], x[1], x[2], y[0], y[1], y[2]];
    }
    /// <summary>Kreuzprodukt für Kräfte: v ×_f f</summary>
    public static double[] CrossF(double[] v, double[] f)
    {
        double[] w = [v[0], v[1], v[2]], u = [v[3], v[4], v[5]], n = [f[0], f[1], f[2]], g = [f[3], f[4], f[5]];
        var x = Add3(Cross(w, n), Cross(u, g)); var y = Cross(w, g);
        return [x[0], x[1], x[2], y[0], y[1], y[2]];
    }
    public static double[] Cross(double[] a, double[] b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

    /// <summary>Räumliche Trägheit aus Masse m, Schwerpunkt c und Trägheit Ic um den Schwerpunkt (alles im Körperrahmen)</summary>
    public static double[] Inertia(double m, double[] c, double[] ic)
    {
        var cx = Skew(c);
        var top = Mul3(cx, T3(cx));   // cx·cxᵀ
        var r = new double[36];
        for (int i = 0; i < 3; i++)
            for (int j = 0; j < 3; j++)
            {
                r[i * 6 + j] = ic[i * 3 + j] + m * top[i * 3 + j];
                r[i * 6 + j + 3] = m * cx[i * 3 + j];
                r[(i + 3) * 6 + j] = m * cx[j * 3 + i];
                r[(i + 3) * 6 + j + 3] = i == j ? m : 0;
            }
        return r;
    }
}

/// <summary>Was die Blöcke des Mehrkörpersystems beitragen (aus ihren Parametern)</summary>
internal static class MultibodyParts
{
    /// <summary>Rahmen-Anschlüsse links/rechts und Signalein-/-ausgänge je Blocktyp; muss zu library.ts passen</summary>
    public static readonly Dictionary<string, (int Left, int Right, int In, int Out)> Ports = new()
    {
        ["MbWorld"] = (0, 1, 0, 0),
        ["MbTransform"] = (1, 1, 0, 0),
        ["MbSolid"] = (1, 0, 0, 0),
        ["MbRevolute"] = (1, 1, 1, 2),
        ["MbPrismatic"] = (1, 1, 1, 2),
        ["MbSensor"] = (1, 0, 0, 3),
        ["MbForce"] = (1, 0, 3, 0),
    };
}

/// <summary>Ein Baum aus Körpern und Gelenken als Block des Simulators</summary>
internal sealed class MultibodyBlock : SimBlock
{
    internal sealed class Joint
    {
        public string Id = "";
        public bool Prismatic;
        /// <summary>−1: Gelenk von F nach B durchlaufen (Basis ist F), Koordinate läuft umgekehrt</summary>
        public double Sign = 1;
        public int Parent = -1;
        /// <summary>Lage des Basisrahmens im Rahmen des Elternkörpers</summary>
        public double[] TE = Spatial.I3, Tr = [0, 0, 0];
        public double K, B, Rest, Q0, Qd0;
        public int In = -1, OutQ = -1;
    }
    internal sealed class Solid
    {
        public string Id = "";
        public int Body = -1;
        public double[] E = Spatial.I3, R = [0, 0, 0];
        public double Mass;
        public double[] Ic = new double[9];
        /// <summary>Nummer unter allen Körpern des Modells (Blockreihenfolge), für die 3D-Ansicht</summary>
        public int Index;
    }
    internal sealed class Attach { public string Id = ""; public int Body = -1; public double[] E = Spatial.I3, R = [0, 0, 0]; public int Port; }

    private readonly Joint[] joints;
    private readonly Solid[] solids;
    private readonly Attach[] sensors, forces;
    private readonly double[] gravity;
    private readonly int n, ni, no;
    private readonly double[][] inertia;
    private readonly double[] s = new double[6];
    // Zwischenwerte eines Auswertens
    private readonly double[][] xUp, v, a, f;
    private readonly double[][] e0;
    private readonly double[][] r0;

    public MultibodyBlock(Joint[] joints, Solid[] solids, Attach[] sensors, Attach[] forces, double[] gravity, int ni, int no)
    {
        this.joints = joints; this.solids = solids; this.sensors = sensors; this.forces = forces; this.gravity = gravity;
        n = joints.Length; this.ni = ni; this.no = no;
        inertia = new double[n][];
        for (int i = 0; i < n; i++) inertia[i] = new double[36];
        foreach (var so in solids)
        {
            if (so.Body < 0) continue;
            // Trägheit um den Schwerpunkt in Körperachsen: Rᵀ·I·R mit R = E (Körper → Körperform)
            var ic = Spatial.Mul3(Spatial.T3(so.E), Spatial.Mul3(so.Ic, so.E));
            inertia[so.Body] = Spatial.Add(inertia[so.Body], Spatial.Inertia(so.Mass, so.R, ic));
        }
        for (int i = 0; i < n; i++)
            if (inertia[i][35] <= 0 && Leaf(i))
                throw new Exception($"{joints[i].Id}: Am Folgerahmen hängt kein Körper (Masse 0). Einen Körper anschließen");
        xUp = new double[n][]; v = new double[n][]; a = new double[n][]; f = new double[n][]; e0 = new double[n][]; r0 = new double[n][];
    }

    private bool Leaf(int i) { for (int j = 0; j < n; j++) if (joints[j].Parent == i) return false; return true; }

    public override int Inputs(Resolved r) => ni;
    /// <summary>Signale der Gelenke und Sensoren, dahinter ein Vektor mit Lage und Drehung der Körper (3D-Ansicht)</summary>
    public override int Outputs(Resolved r) => no + 1;
    public override int States(Resolved r) => 2 * n;
    public override bool Feedthrough(Resolved r) => false;
    public override int[]? Widths(Resolved r, int[] inputs) => [.. Enumerable.Repeat(1, no), Math.Max(1, View * solids.Length)];

    public override void Init(Ctx c)
    {
        for (int i = 0; i < n; i++) { c.X[i] = joints[i].Q0; c.X[n + i] = joints[i].Qd0; }
    }

    /// <summary>Gelenktransformation XJ(q) und Bewegungsachse S</summary>
    private double[] Xj(Joint j, double q)
    {
        var qq = j.Sign * q;
        return j.Prismatic ? Spatial.X(Spatial.I3, [0, 0, qq]) : Spatial.X(Spatial.Rot([0, 0, 1], qq), [0, 0, 0]);
    }
    private double[] S(Joint j) { Array.Clear(s); s[j.Prismatic ? 5 : 2] = j.Sign; return (double[])s.Clone(); }

    /// <summary>Lage aller Körper in der Welt: e0 (Welt → Körper), r0 (Ursprung in Weltkoordinaten)</summary>
    private void Kinematics(ReadOnlySpan<double> q)
    {
        for (int i = 0; i < n; i++)
        {
            var j = joints[i];
            var qq = j.Sign * q[i];
            double[] ej = j.Prismatic ? Spatial.I3 : Spatial.Rot([0, 0, 1], qq), rj = j.Prismatic ? [0, 0, qq] : [0, 0, 0];
            // Basis im Elternkörper, dann Gelenk
            var e = Spatial.Mul3(ej, j.TE);
            var r = Spatial.Add3(j.Tr, Spatial.Mv3(Spatial.T3(j.TE), rj));
            xUp[i] = Spatial.X(e, r);
            if (j.Parent < 0) { e0[i] = e; r0[i] = r; }
            else { e0[i] = Spatial.Mul3(e, e0[j.Parent]); r0[i] = Spatial.Add3(r0[j.Parent], Spatial.Mv3(Spatial.T3(e0[j.Parent]), r)); }
        }
    }

    private double[] WorldPoint(int body, double[] p) => body < 0 ? p : Spatial.Add3(r0[body], Spatial.Mv3(Spatial.T3(e0[body]), p));

    public override void Output(Ctx c)
    {
        var q = c.X[..n];
        Kinematics(q);
        foreach (var j in joints) if (j.OutQ >= 0) { var i = Array.IndexOf(joints, j); c.Y[j.OutQ] = c.X[i]; c.Y[j.OutQ + 1] = c.X[n + i]; }
        foreach (var se in sensors)
        {
            var p = WorldPoint(se.Body, se.R);
            for (int k = 0; k < 3; k++) c.Y[se.Port + k] = p[k];
        }
        // Je Körper: Nummer im Modell, Ursprung (3) und Achsen in Weltkoordinaten (Matrix zeilenweise, 9)
        for (int k = 0; k < solids.Length; k++)
        {
            var so = solids[k];
            var p = WorldPoint(so.Body, so.R);
            var ew = so.Body < 0 ? so.E : Spatial.Mul3(so.E, e0[so.Body]);
            var rot = Spatial.T3(ew);
            c.Y[no + View * k] = so.Index;
            for (int m = 0; m < 3; m++) c.Y[no + View * k + 1 + m] = p[m];
            for (int m = 0; m < 9; m++) c.Y[no + View * k + 4 + m] = rot[m];
        }
    }

    public override void Derivative(Ctx c)
    {
        var q = c.X[..n].ToArray();
        var qd = c.X[n..].ToArray();
        Kinematics(q);
        // τ: Antrieb, Feder, Dämpfer
        var tau = new double[n];
        for (int i = 0; i < n; i++)
        {
            var j = joints[i];
            tau[i] = (j.In >= 0 ? c.U[j.In] : 0) - j.K * (q[i] - j.Rest) - j.B * qd[i];
        }
        // RNEA mit q̈ = 0: C(q, q̇) samt Schwerkraft (Basis beschleunigt mit −g) und äußeren Kräften
        double[] a0 = [0, 0, 0, -gravity[0], -gravity[1], -gravity[2]];
        var ext = new double[n][];
        foreach (var fo in forces)
        {
            if (fo.Body < 0) continue;
            var fw = new[] { c.U[fo.Port], c.U[fo.Port + 1], c.U[fo.Port + 2] };
            var fb = Spatial.Mv3(e0[fo.Body], fw);
            var nb = Spatial.Cross(fo.R, fb);
            ext[fo.Body] = Spatial.Add(ext[fo.Body] ?? new double[6], [nb[0], nb[1], nb[2], fb[0], fb[1], fb[2]]);
        }
        for (int i = 0; i < n; i++)
        {
            var j = joints[i];
            var si = S(j);
            var vj = new double[6]; for (int k = 0; k < 6; k++) vj[k] = si[k] * qd[i];
            if (j.Parent < 0) { v[i] = vj; a[i] = Spatial.Mv(xUp[i], a0); }
            else { v[i] = Spatial.Add(Spatial.Mv(xUp[i], v[j.Parent]), vj); a[i] = Spatial.Mv(xUp[i], a[j.Parent]); }
            a[i] = Spatial.Add(a[i], Spatial.CrossM(v[i], vj));
            f[i] = Spatial.Add(Spatial.Mv(inertia[i], a[i]), Spatial.CrossF(v[i], Spatial.Mv(inertia[i], v[i])));
            if (ext[i] != null) for (int k = 0; k < 6; k++) f[i][k] -= ext[i][k];
        }
        var cBias = new double[n];
        for (int i = n - 1; i >= 0; i--)
        {
            cBias[i] = Spatial.Dot(S(joints[i]), f[i]);
            var p = joints[i].Parent;
            if (p >= 0) f[p] = Spatial.Add(f[p], Spatial.MTv(xUp[i], f[i]));
        }
        // CRBA: H aus den zusammengesetzten Trägheiten
        var ic = new double[n][];
        for (int i = 0; i < n; i++) ic[i] = (double[])inertia[i].Clone();
        for (int i = n - 1; i >= 0; i--)
        {
            var p = joints[i].Parent;
            if (p >= 0) ic[p] = Spatial.Add(ic[p], Spatial.Mul(Spatial.T(xUp[i]), Spatial.Mul(ic[i], xUp[i])));
        }
        var h = new double[n * n];
        for (int i = 0; i < n; i++)
        {
            var fi = Spatial.Mv(ic[i], S(joints[i]));
            h[i * n + i] = Spatial.Dot(S(joints[i]), fi);
            var jj = i;
            while (joints[jj].Parent >= 0)
            {
                fi = Spatial.MTv(xUp[jj], fi);
                jj = joints[jj].Parent;
                h[i * n + jj] = h[jj * n + i] = Spatial.Dot(S(joints[jj]), fi);
            }
        }
        var rhs = new double[n];
        for (int i = 0; i < n; i++) rhs[i] = tau[i] - cBias[i];
        var qdd = Solve(h, rhs, n);
        for (int i = 0; i < n; i++) { c.Dx[i] = qd[i]; c.Dx[n + i] = qdd[i]; }
    }

    /// <summary>Gauß mit Spaltenpivot (H ist symmetrisch positiv definit, wenn jeder bewegte Körper Masse hat)</summary>
    private static double[] Solve(double[] m, double[] b, int n)
    {
        var x = (double[])b.Clone();
        var a = (double[])m.Clone();
        for (int k = 0; k < n; k++)
        {
            int p = k;
            for (int i = k + 1; i < n; i++) if (Math.Abs(a[i * n + k]) > Math.Abs(a[p * n + k])) p = i;
            if (Math.Abs(a[p * n + k]) < 1e-300) throw new Exception("Massenmatrix singulär: Hängt an jedem Gelenk ein Körper mit Masse und Trägheit?");
            if (p != k) { for (int j = 0; j < n; j++) (a[k * n + j], a[p * n + j]) = (a[p * n + j], a[k * n + j]); (x[k], x[p]) = (x[p], x[k]); }
            for (int i = k + 1; i < n; i++)
            {
                var g = a[i * n + k] / a[k * n + k];
                if (g == 0) continue;
                for (int j = k; j < n; j++) a[i * n + j] -= g * a[k * n + j];
                x[i] -= g * x[k];
            }
        }
        for (int i = n - 1; i >= 0; i--) { for (int j = i + 1; j < n; j++) x[i] -= a[i * n + j] * x[j]; x[i] /= a[i * n + i]; }
        return x;
    }

    // ---- Modell umbauen ----------------------------------------------------------------------------------------------
    internal const string Prefix = "~mehrkoerper";
    /// <summary>Kanäle je Körper im verborgenen Scope „~mehrkoerper:ansicht:Welt“: Nummer, Lage, Drehmatrix</summary>
    internal const int View = 13;

    private static double[] Vec(SimBlockInstance b, string name, double[] fallback)
    {
        var v = b.V.TryGetValue(name, out var x) ? x : b.P.TryGetValue(name, out var y) ? [y] : fallback;
        if (v.Length != fallback.Length || v.Any(d => !double.IsFinite(d))) throw new SimulationException($"{b.Id}: {name} braucht {fallback.Length} Zahlen", b.Id);
        return v;
    }
    private static double P(SimBlockInstance b, string name, double fallback) => b.P.TryGetValue(name, out var v) && !double.IsNaN(v) ? v : fallback;

    /// <summary>Trägheit der Form um ihren Schwerpunkt in eigenen Achsen. Form 0 Quader (x, y, z), 1 Zylinder (r, Länge längs z), 2 Kugel (r)</summary>
    internal static double[] ShapeInertia(int form, double[] dim, double m)
    {
        double ix, iy, iz;
        switch (form)
        {
            case 1: { double r = dim[0], l = dim[1]; ix = iy = m * (3 * r * r + l * l) / 12; iz = m * r * r / 2; break; }
            case 2: { var r = dim[0]; ix = iy = iz = 2 * m * r * r / 5; break; }
            default: ix = m * (dim[1] * dim[1] + dim[2] * dim[2]) / 12; iy = m * (dim[0] * dim[0] + dim[2] * dim[2]) / 12; iz = m * (dim[0] * dim[0] + dim[1] * dim[1]) / 12; break;
        }
        return [ix, 0, 0, 0, iy, 0, 0, 0, iz];
    }

    /// <summary>Ersetzt die Mehrkörper-Blöcke durch je einen Block pro Welt; ohne solche Blöcke bleibt alles gleich</summary>
    public static (SimModel, Func<string, SimBlock?>) Rewrite(SimModel model, Func<string, SimBlock?> create)
    {
        var parts = model.Blocks.Where(b => MultibodyParts.Ports.ContainsKey(b.Type)).ToDictionary(b => b.Id);
        if (parts.Count == 0) return (model, create);

        // Rahmen-Anschlüsse: je Block erst links, dann rechts
        var portBase = new Dictionary<string, int>();
        var owner = new List<string>();
        foreach (var b in parts.Values)
        {
            var pp = MultibodyParts.Ports[b.Type];
            portBase[b.Id] = owner.Count;
            for (int k = 0; k < pp.Left + pp.Right; k++) owner.Add(b.Id);
        }
        var uf = new int[owner.Count];
        for (int i = 0; i < uf.Length; i++) uf[i] = i;
        int Find(int i) { while (uf[i] != i) i = uf[i] = uf[uf[i]]; return i; }
        int? Frame(SimEnd e, bool from)
        {
            if (!parts.TryGetValue(e.Block, out var b)) return null;
            var pp = MultibodyParts.Ports[b.Type];
            var k = e.Port - (from ? pp.Out : pp.In);
            if (k < 0 || k >= (from ? pp.Right : pp.Left)) return null;
            return portBase[b.Id] + (from ? pp.Left : 0) + k;
        }
        var lines = new List<SimLine>();
        foreach (var l in model.Lines)
        {
            var x = Frame(l.From, true);
            var y = Frame(l.To, false);
            if (x == null && y == null) { lines.Add(l); continue; }
            if (x == null || y == null)
            {
                var mb = x != null ? l.From.Block : l.To.Block;
                throw new SimulationException($"{mb}: Rahmen-Anschluss mit einem Signal oder einer anderen Domäne verbunden", mb);
            }
            int ra = Find(x.Value), rb = Find(y.Value);
            if (ra != rb) uf[Math.Max(ra, rb)] = Math.Min(ra, rb);
        }

        // Kanten zwischen Rahmen: starre Transformationen und Gelenke
        var worlds = parts.Values.Where(b => b.Type == "MbWorld").ToList();
        if (worlds.Count == 0) throw new SimulationException($"{parts.Keys.First()}: Mehrkörpersystem ohne Welt. Den Block „Welt“ einsetzen und anschließen", parts.Keys.First());
        var edges = new Dictionary<int, List<(SimBlockInstance B, bool Forward, int Other)>>();
        void Edge(int x, int y, SimBlockInstance b)
        {
            int fx = Find(x), fy = Find(y);
            if (!edges.TryGetValue(fx, out var lx)) edges[fx] = lx = new();
            if (!edges.TryGetValue(fy, out var ly)) edges[fy] = ly = new();
            lx.Add((b, true, fy)); ly.Add((b, false, fx));
        }
        foreach (var b in parts.Values)
            if (b.Type is "MbTransform" or "MbRevolute" or "MbPrismatic") Edge(portBase[b.Id], portBase[b.Id] + 1, b);

        // Pose je Rahmen: Körper und Lage darin (E: Körper → Rahmen, r: Ursprung im Körper)
        var pose = new Dictionary<int, (int Body, double[] E, double[] R, int Tree)>();
        var joints = new List<Joint>();
        var jointTree = new List<int>();
        var gravity = new List<double[]>();
        foreach (var w in worlds)
        {
            var root = Find(portBase[w.Id]);
            if (pose.ContainsKey(root)) throw new SimulationException($"{w.Id}: Zwei Welten im selben Mehrkörpersystem", w.Id);
            gravity.Add(Vec(w, "Schwerkraft", [0, 0, -9.81]));
            var tree = gravity.Count - 1;
            pose[root] = (-1, Spatial.I3, [0, 0, 0], tree);
            var todo = new Queue<int>([root]);
            var used = new HashSet<string>();
            while (todo.Count > 0)
            {
                var fr = todo.Dequeue();
                var (body, e, r, _) = pose[fr];
                if (!edges.TryGetValue(fr, out var list)) continue;
                foreach (var (b, fwd, other) in list)
                {
                    if (!used.Add(b.Id)) continue;
                    if (pose.ContainsKey(other))
                        throw new SimulationException($"{b.Id}: Geschlossene kinematische Kette (Schleife). Das geht noch nicht: Ketten müssen ein Baum von der Welt aus sein", b.Id);
                    if (b.Type == "MbTransform")
                    {
                        var te = Spatial.Rot(Vec(b, "Drehachse", [0, 0, 1]), P(b, "Winkel", 0) * Math.PI / 180);
                        var tr = Vec(b, "Verschiebung", [0, 0, 0]);
                        double[] ne, nr;
                        if (fwd) { ne = Spatial.Mul3(te, e); nr = Spatial.Add3(r, Spatial.Mv3(Spatial.T3(e), tr)); }
                        else
                        {
                            // rückwärts: B liegt in F bei −Eᵀ… umgekehrt; Rahmen B = F · T⁻¹
                            var ie = Spatial.T3(te);
                            var ir = Spatial.Mv3(te, tr); ir = [-ir[0], -ir[1], -ir[2]];
                            ne = Spatial.Mul3(ie, e); nr = Spatial.Add3(r, Spatial.Mv3(Spatial.T3(e), ir));
                        }
                        pose[other] = (body, ne, nr, tree);
                    }
                    else
                    {
                        var pr = b.Type == "MbPrismatic";
                        var j = new Joint
                        {
                            Id = b.Id, Prismatic = pr, Sign = fwd ? 1 : -1, Parent = body, TE = e, Tr = r,
                            K = Math.Max(0, P(b, "Federsteifigkeit", 0)), B = Math.Max(0, P(b, "Daempfung", 0)),
                            Rest = P(b, "Ruhelage", 0), Q0 = P(b, "q0", 0), Qd0 = P(b, "qd0", 0),
                        };
                        joints.Add(j); jointTree.Add(tree);
                        pose[other] = (joints.Count - 1, Spatial.I3, [0, 0, 0], tree);
                    }
                    todo.Enqueue(other);
                }
            }
        }
        foreach (var b in parts.Values)
            if (!pose.ContainsKey(Find(portBase[b.Id])))
                throw new SimulationException($"{b.Id}: nicht mit einer Welt verbunden", b.Id);

        // je Welt ein Block
        var blocks = model.Blocks.Where(b => !parts.ContainsKey(b.Id)).ToList();
        var made = new Dictionary<string, Func<SimBlock>>();
        var remapIn = new Dictionary<(string, int), SimEnd>();
        var remapOut = new Dictionary<(string, int), SimEnd>();
        for (int t = 0; t < worlds.Count; t++)
        {
            var id = worlds.Count == 1 ? Prefix : $"{Prefix}{t + 1}";
            // Gelenke dieses Baums, Eltern vor Kindern (Reihenfolge der Breitensuche), Körper neu nummeriert
            var mine = Enumerable.Range(0, joints.Count).Where(i => jointTree[i] == t).ToList();
            var index = mine.Select((g, k) => (g, k)).ToDictionary(x => x.g, x => x.k);
            var js = mine.Select(g => joints[g]).ToArray();
            foreach (var j in js) if (j.Parent >= 0) j.Parent = index[j.Parent];
            int Body(int g) => g < 0 ? -1 : index[g];
            var solids = new List<Solid>();
            var sensors = new List<Attach>();
            var forces = new List<Attach>();
            int ni = 0, no = 0;
            // Signale in der Reihenfolge der Blöcke im Modell
            foreach (var b in parts.Values)
            {
                var (g, e, r, tree) = pose[Find(portBase[b.Id])];
                if (tree != t) continue;
                switch (b.Type)
                {
                    case "MbSolid":
                    {
                        var form = (int)P(b, "Form", 0);
                        var dim = Vec(b, "Abmessungen", [0.1, 0.1, 0.1]);
                        var m = P(b, "Masse", 1);
                        if (!(m >= 0) || dim.Take(form == 0 ? 3 : form == 1 ? 2 : 1).Any(d => !(d > 0)))
                            throw new SimulationException($"{b.Id}: Masse ≥ 0 und Abmessungen > 0", b.Id);
                        solids.Add(new Solid { Index = parts.Values.Where(x => x.Type == "MbSolid").TakeWhile(x => x != b).Count(), Id = b.Id, Body = Body(g), E = e, R = r, Mass = m, Ic = ShapeInertia(form, dim, m) });
                        break;
                    }
                    case "MbRevolute" or "MbPrismatic":
                    {
                        var j = js.First(x => x.Id == b.Id);
                        remapIn[(b.Id, 0)] = new SimEnd { Block = id, Port = ni }; j.In = ni++;
                        remapOut[(b.Id, 0)] = new SimEnd { Block = id, Port = no }; remapOut[(b.Id, 1)] = new SimEnd { Block = id, Port = no + 1 }; j.OutQ = no; no += 2;
                        break;
                    }
                    case "MbSensor":
                        for (int k = 0; k < 3; k++) remapOut[(b.Id, k)] = new SimEnd { Block = id, Port = no + k };
                        sensors.Add(new Attach { Id = b.Id, Body = Body(g), E = e, R = r, Port = no }); no += 3;
                        break;
                    case "MbForce":
                        for (int k = 0; k < 3; k++) remapIn[(b.Id, k)] = new SimEnd { Block = id, Port = ni + k };
                        forces.Add(new Attach { Id = b.Id, Body = Body(g), E = e, R = r, Port = ni }); ni += 3;
                        break;
                }
            }
            MultibodyBlock first;
            try { first = new MultibodyBlock(js, [.. solids], [.. sensors], [.. forces], gravity[t], ni, no); }
            catch (SimulationException) { throw; }
            catch (Exception e) { var who = e.Message.Split(':')[0]; throw new SimulationException(e.Message, parts.ContainsKey(who) ? who : null); }
            var args = (js, solids: solids.ToArray(), sensors: sensors.ToArray(), forces: forces.ToArray(), g: gravity[t], ni, no);
            var usedFirst = false;
            made[id] = () =>
            {
                if (!usedFirst) { usedFirst = true; return first; }
                return new MultibodyBlock(args.js, args.solids, args.sensors, args.forces, args.g, args.ni, args.no);
            };
            blocks.Add(new SimBlockInstance { Id = id, Type = id });
            // Verborgener Scope für die 3D-Ansicht: Lage und Drehung je Körper (web/src/ui/mechanics-view.ts)
            if (solids.Count > 0)
            {
                var view = $"{Prefix}:ansicht:{worlds[t].Id}";
                blocks.Add(new SimBlockInstance { Id = view, Type = "Scope", P = new() { ["Eingaenge"] = 1 } });
                lines.Add(new SimLine { From = new SimEnd { Block = id, Port = no }, To = new SimEnd { Block = view, Port = 0 } });
            }
        }
        foreach (var l in lines)
        {
            if (remapIn.TryGetValue((l.To.Block, l.To.Port), out var to)) l.To = to;
            if (remapOut.TryGetValue((l.From.Block, l.From.Port), out var from)) l.From = from;
        }
        var result = new SimModel
        {
            StopTime = model.StopTime, Step = model.Step, Solver = model.Solver, RelTol = model.RelTol, AbsTol = model.AbsTol,
            MaxStep = model.MaxStep, ZeroCrossing = model.ZeroCrossing, InitialState = model.InitialState, SaveFinalState = model.SaveFinalState,
            Blocks = [.. blocks], Lines = [.. lines],
        };
        return (result, type => made.TryGetValue(type, out var f) ? f() : create(type));
    }
}
