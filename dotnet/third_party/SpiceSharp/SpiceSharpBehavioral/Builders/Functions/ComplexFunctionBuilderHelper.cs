using SpiceSharp;
using SpiceSharpBehavioral.Diagnostics;
using SpiceSharpBehavioral.Parsers.Nodes;
using System;
using System.Collections.Generic;
using System.Numerics;

namespace SpiceSharpBehavioral.Builders.Functions
{
    /// <summary>
    /// Helper methods for a <see cref="IFunctionBuilder{T}"/> of complex values.
    /// </summary>
    /// <remarks>
    /// MatPerfekt: each function returns a closure instead of emitting IL. "sgn" and "round" emitted invalid IL for complex
    /// arguments in Spice#Behavioral; here they act on the real part.
    /// </remarks>
    public static class ComplexFunctionBuilderHelper
    {
        private static readonly Random _rnd = new Random();

        /// <summary>
        /// A delegate that builds a function from its arguments.
        /// </summary>
        /// <param name="state">The builder state.</param>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The delegate that evaluates the function.</returns>
        public delegate Func<Complex> ApplyFunction(IFunctionState<Complex> state, IReadOnlyList<Node> arguments);

        /// <summary>
        /// Gets a dictionary of default functions.
        /// </summary>
        public static Dictionary<string, ApplyFunction> Defaults { get; set; } = new Dictionary<string, ApplyFunction>(StringComparer.OrdinalIgnoreCase)
        {
            { "abs", (s, a) => s.Call(HelperFunctions.Abs, a) },
            { "sgn", (s, a) => s.Call(x => new Complex(Math.Sign(x.Real), 0.0), a) },
            { "sqrt", (s, a) => s.Call(HelperFunctions.Sqrt, a) },
            { "pow", (s, a) => s.Call(Complex.Pow, a) },
            { "pwr", (s, a) => s.Call(HelperFunctions.Power, a) },
            { "log", (s, a) => s.Call(HelperFunctions.Log, a) }, { "ln", (s, a) => s.Call(HelperFunctions.Log, a) },
            { "pwrs", (s, a) => s.Call(HelperFunctions.Power2, a) },
            { "log10", (s, a) => s.Call(HelperFunctions.Log10, a) },
            { "exp", (s, a) => s.Call(Complex.Exp, a) },
            { "sin", (s, a) => s.Call(Complex.Sin, a) },
            { "cos", (s, a) => s.Call(Complex.Cos, a) },
            { "tan", (s, a) => s.Call(Complex.Tan, a) },
            { "sinh", (s, a) => s.Call(Complex.Sinh, a) },
            { "cosh", (s, a) => s.Call(Complex.Cosh, a) },
            { "tanh", (s, a) => s.Call(Complex.Tanh, a) },
            { "asin", (s, a) => s.Call(Complex.Asin, a) }, { "arcsin", (s, a) => s.Call(Complex.Asin, a) },
            { "acos", (s, a) => s.Call(Complex.Acos, a) }, { "arccos", (s, a) => s.Call(Complex.Acos, a) },
            { "atan", (s, a) => s.Call(Complex.Atan, a) }, { "arctan", (s, a) => s.Call(Complex.Atan, a) },
            { "atan2", (s, a) => s.Call(HelperFunctions.Atan2, a) },
            { "atanh", (s, a) => s.Call(HelperFunctions.Atanh, a) },
            { "hypot", (s, a) => s.Call(HelperFunctions.Hypot, a) },
            { "u", (s, a) => s.Call(HelperFunctions.Step, a) }, { "du(0)", Zero },
            { "u2", (s, a) => s.Call(HelperFunctions.Step2, a) }, { "du2(0)", (s, a) => s.Call(HelperFunctions.Step2Derivative, a) },
            { "uramp", (s, a) => s.Call(HelperFunctions.Ramp, a) }, { "duramp(0)", (s, a) => s.Call(HelperFunctions.RampDerivative, a) },
            { "ceil", (s, a) => s.Call(HelperFunctions.Ceiling, a) },
            { "floor", (s, a) => s.Call(HelperFunctions.Floor, a) },
            { "nint", (s, a) => s.Call(x => HelperFunctions.Round(x, 0), a) },
            { "round", (s, a) => s.Call((x, n) => HelperFunctions.Round(x, (int)n.Real), a) },
            { "square", (s, a) => s.Call(HelperFunctions.Square, a) },
            { "pwl", Pwl }, { "dpwl(0)", PwlDerivative },
            { "table", Pwl }, { "dtable(0)", PwlDerivative },
            { "tbl", Pwl }, { "dtbl(0)", PwlDerivative },
            { "min", (s, a) => s.Call(HelperFunctions.Min, a) },
            { "max", (s, a) => s.Call(HelperFunctions.Max, a) },
            { "rnd", Random }, { "rand", Random },
            { "if", If },
            { "limit", (s, a) => s.Call(HelperFunctions.Limit, a) },
            { "db", (s, a) => s.Call(HelperFunctions.Decibels, a) },
            { "arg", (s, a) => s.Call(HelperFunctions.Phase, a) },
            { "real", (s, a) => s.Call(HelperFunctions.Real, a) },
            { "imag", (s, a) => s.Call(HelperFunctions.Imag, a) },
        };

        /// <summary>
        /// Registers the default functions.
        /// </summary>
        /// <param name="builder">The builder.</param>
        public static void RegisterDefaultFunctions(this IFunctionBuilder<Complex> builder)
        {
            builder.ThrowIfNull(nameof(builder));
            builder.FunctionFound += OnFunctionFound;
        }

        private static void OnFunctionFound(object sender, FunctionFoundEventArgs<Complex> args)
        {
            if (!args.Created && Defaults.TryGetValue(args.Function.Name, out var func))
                args.Result = func(args.State, args.Function.Arguments);
        }

        /// <summary>
        /// Remaps the default functions with another comparer (case sensitivity).
        /// </summary>
        /// <param name="comparer">The comparer.</param>
        public static void RemapFunctions(IEqualityComparer<string> comparer)
        {
            var nmap = new Dictionary<string, ApplyFunction>(comparer);
            foreach (var map in Defaults)
                nmap.Add(map.Key, map.Value);
            Defaults = nmap;
        }

        private static Func<Complex> Zero(IFunctionState<Complex> state, IReadOnlyList<Node> arguments) => () => Complex.Zero;
        private static Func<Complex> Random(IFunctionState<Complex> state, IReadOnlyList<Node> arguments) => () => new Complex(_rnd.NextDouble(), 0.0);

        private static Func<Complex> If(IFunctionState<Complex> state, IReadOnlyList<Node> arguments)
        {
            arguments.Check(3);
            Func<Complex> c = state.Build(arguments[0]), t = state.Build(arguments[1]), f = state.Build(arguments[2]);
            return () => c().Real > 0.5 ? t() : f();
        }

        private static Func<Complex> Pwl(IFunctionState<Complex> state, IReadOnlyList<Node> arguments)
            => Table(state, arguments, HelperFunctions.Pwl);

        private static Func<Complex> PwlDerivative(IFunctionState<Complex> state, IReadOnlyList<Node> arguments)
            => Table(state, arguments, HelperFunctions.PwlDerivative);

        private static Func<Complex> Table(IFunctionState<Complex> state, IReadOnlyList<Node> arguments, Func<double, Point[], double> table)
        {
            if (arguments.Count < 3)
                throw new ArgumentMismatchException(3, arguments.Count);
            int points = (arguments.Count - 1) / 2;
            if (arguments.Count % 2 == 0)
                throw new ArgumentMismatchException(points * 2 + 1, arguments.Count);
            var f = state.BuildAll(arguments);
            return () =>
            {
                var x = f[0]().Real;
                var data = new Point[points];
                for (var i = 0; i < points; i++)
                    data[i] = new Point(f[i * 2 + 1]().Real, f[i * 2 + 2]().Real);
                return new Complex(table(x, data), 0.0);
            };
        }
    }
}
