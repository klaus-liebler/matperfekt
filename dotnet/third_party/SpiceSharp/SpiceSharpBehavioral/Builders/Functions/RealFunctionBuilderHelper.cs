using SpiceSharp;
using SpiceSharpBehavioral.Diagnostics;
using SpiceSharpBehavioral.Parsers.Nodes;
using System;
using System.Collections.Generic;

namespace SpiceSharpBehavioral.Builders.Functions
{
    /// <summary>
    /// Helper methods for a <see cref="IFunctionBuilder{T}"/> of real values.
    /// </summary>
    /// <remarks>
    /// MatPerfekt: each function returns a closure instead of emitting IL.
    /// </remarks>
    public static class RealFunctionBuilderHelper
    {
        private static readonly Random _rnd = new Random();

        /// <summary>
        /// A delegate that builds a function from its arguments.
        /// </summary>
        /// <param name="state">The builder state.</param>
        /// <param name="arguments">The arguments.</param>
        /// <returns>The delegate that evaluates the function.</returns>
        public delegate Func<double> ApplyFunction(IFunctionState<double> state, IReadOnlyList<Node> arguments);

        /// <summary>
        /// Gets a dictionary of default functions.
        /// </summary>
        public static Dictionary<string, ApplyFunction> Defaults { get; set; } = new Dictionary<string, ApplyFunction>(StringComparer.OrdinalIgnoreCase)
        {
            { "abs", (s, a) => s.Call(Math.Abs, a) },
            { "sgn", (s, a) => s.Call(x => Math.Sign(x), a) },
            { "sqrt", (s, a) => s.Call(HelperFunctions.Sqrt, a) },
            { "pow", (s, a) => s.Call(HelperFunctions.Pow, a) },
            { "pwr", (s, a) => s.Call(HelperFunctions.Power, a) },
            { "log", (s, a) => s.Call(HelperFunctions.Log, a) }, { "ln", (s, a) => s.Call(HelperFunctions.Log, a) },
            { "pwrs", (s, a) => s.Call(HelperFunctions.Power2, a) },
            { "log10", (s, a) => s.Call(HelperFunctions.Log10, a) },
            { "exp", (s, a) => s.Call(Math.Exp, a) },
            { "sin", (s, a) => s.Call(Math.Sin, a) },
            { "cos", (s, a) => s.Call(Math.Cos, a) },
            { "tan", (s, a) => s.Call(Math.Tan, a) },
            { "sinh", (s, a) => s.Call(Math.Sinh, a) },
            { "cosh", (s, a) => s.Call(Math.Cosh, a) },
            { "tanh", (s, a) => s.Call(Math.Tanh, a) },
            { "asin", (s, a) => s.Call(Math.Asin, a) }, { "arcsin", (s, a) => s.Call(Math.Asin, a) },
            { "acos", (s, a) => s.Call(Math.Acos, a) }, { "arccos", (s, a) => s.Call(Math.Acos, a) },
            { "atan", (s, a) => s.Call(Math.Atan, a) }, { "arctan", (s, a) => s.Call(Math.Atan, a) },
            { "atan2", (s, a) => s.Call(Math.Atan2, a) },
            { "atanh", (s, a) => s.Call(HelperFunctions.Atanh, a) },
            { "hypot", (s, a) => s.Call(HelperFunctions.Hypot, a) },
            { "u", (s, a) => s.Call(HelperFunctions.Step, a) }, { "du(0)", Zero },
            { "u2", (s, a) => s.Call(HelperFunctions.Step2, a) }, { "du2(0)", (s, a) => s.Call(HelperFunctions.Step2Derivative, a) },
            { "uramp", (s, a) => s.Call(HelperFunctions.Ramp, a) }, { "duramp(0)", (s, a) => s.Call(HelperFunctions.RampDerivative, a) },
            { "ceil", (s, a) => s.Call(Math.Ceiling, a) },
            { "floor", (s, a) => s.Call(Math.Floor, a) },
            { "nint", (s, a) => s.Call(x => Math.Round(x, 0), a) },
            { "round", (s, a) => s.Call((x, n) => Math.Round(x, (int)n), a) },
            { "square", (s, a) => s.Call(x => x * x, a) },
            { "pwl", Pwl }, { "dpwl(0)", PwlDerivative },
            { "table", Pwl }, { "dtable(0)", PwlDerivative },
            { "tbl", Pwl }, { "dtbl(0)", PwlDerivative },
            { "min", (s, a) => s.Call(Math.Min, a) },
            { "max", (s, a) => s.Call(Math.Max, a) },
            { "rnd", Random }, { "rand", Random },
            { "if", If },
            { "limit", (s, a) => s.Call(HelperFunctions.Limit, a) },
            { "db", (s, a) => s.Call(x => HelperFunctions.Log10(x) * 20.0, a) },
            { "arg", Zero },
            { "real", (s, a) => s.Build(a.Check(1)[0]) },
            { "imag", Zero },
        };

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

        /// <summary>
        /// Registers the default functions.
        /// </summary>
        /// <param name="builder">The builder.</param>
        public static void RegisterDefaultFunctions(this IFunctionBuilder<double> builder)
        {
            builder.ThrowIfNull(nameof(builder));
            builder.FunctionFound += OnFunctionFound;
        }

        private static void OnFunctionFound(object sender, FunctionFoundEventArgs<double> args)
        {
            if (!args.Created && Defaults.TryGetValue(args.Function.Name, out var func))
                args.Result = func(args.State, args.Function.Arguments);
        }

        private static Func<double> Zero(IFunctionState<double> state, IReadOnlyList<Node> arguments) => () => 0.0;
        private static Func<double> Random(IFunctionState<double> state, IReadOnlyList<Node> arguments) => () => _rnd.NextDouble();

        private static Func<double> If(IFunctionState<double> state, IReadOnlyList<Node> arguments)
        {
            arguments.Check(3);
            Func<double> c = state.Build(arguments[0]), t = state.Build(arguments[1]), f = state.Build(arguments[2]);
            return () => c() > 0.5 ? t() : f();
        }

        private static Func<double> Pwl(IFunctionState<double> state, IReadOnlyList<Node> arguments)
            => Table(state, arguments, HelperFunctions.Pwl);

        private static Func<double> PwlDerivative(IFunctionState<double> state, IReadOnlyList<Node> arguments)
            => Table(state, arguments, HelperFunctions.PwlDerivative);

        private static Func<double> Table(IFunctionState<double> state, IReadOnlyList<Node> arguments, Func<double, Point[], double> table)
        {
            if (arguments.Count < 3)
                throw new ArgumentMismatchException(3, arguments.Count);
            int points = (arguments.Count - 1) / 2;
            if (arguments.Count % 2 == 0)
                throw new ArgumentMismatchException(points * 2 + 1, arguments.Count);
            var f = state.BuildAll(arguments);
            return () =>
            {
                var x = f[0]();
                var data = new Point[points];
                for (var i = 0; i < points; i++)
                    data[i] = new Point(f[i * 2 + 1](), f[i * 2 + 2]());
                return table(x, data);
            };
        }
    }
}
