using SpiceSharpBehavioral.Diagnostics;
using SpiceSharpBehavioral.Parsers.Nodes;
using System;
using System.Collections.Generic;

namespace SpiceSharpBehavioral.Builders.Functions
{
    /// <summary>
    /// The state of a function builder while it turns an expression into a delegate.
    /// </summary>
    /// <remarks>
    /// MatPerfekt: replaces IILState of Spice#Behavioral, which emitted IL into a DynamicMethod (System.Reflection.Emit).
    /// Here every node becomes a closure that calls the closures of its children. No code is generated at run time, so
    /// this works trimmed and ahead-of-time compiled (WebAssembly).
    /// </remarks>
    /// <typeparam name="T">The value type.</typeparam>
    public interface IFunctionState<T>
    {
        /// <summary>
        /// Gets the builder that uses this state.
        /// </summary>
        IFunctionBuilder<T> Builder { get; }

        /// <summary>
        /// Builds a delegate for a node (operators, constants, variables and functions).
        /// </summary>
        /// <param name="node">The node.</param>
        /// <returns>The delegate that evaluates the node.</returns>
        Func<T> Build(Node node);
    }

    /// <summary>
    /// Helpers for <see cref="IFunctionState{T}"/>.
    /// </summary>
    public static class FunctionStateExtensions
    {
        /// <summary>
        /// Checks the number of arguments.
        /// </summary>
        public static IReadOnlyList<Node> Check(this IReadOnlyList<Node> nodes, int expected)
        {
            if (nodes == null || nodes.Count != expected)
                throw new ArgumentMismatchException(expected, nodes?.Count ?? 0);
            return nodes;
        }

        /// <summary>
        /// A function of one argument.
        /// </summary>
        public static Func<T> Call<T>(this IFunctionState<T> state, Func<T, T> function, IReadOnlyList<Node> arguments)
        {
            var a = state.Build(arguments.Check(1)[0]);
            return () => function(a());
        }

        /// <summary>
        /// A function of two arguments.
        /// </summary>
        public static Func<T> Call<T>(this IFunctionState<T> state, Func<T, T, T> function, IReadOnlyList<Node> arguments)
        {
            arguments.Check(2);
            Func<T> a = state.Build(arguments[0]), b = state.Build(arguments[1]);
            return () => function(a(), b());
        }

        /// <summary>
        /// A function of three arguments.
        /// </summary>
        public static Func<T> Call<T>(this IFunctionState<T> state, Func<T, T, T, T> function, IReadOnlyList<Node> arguments)
        {
            arguments.Check(3);
            Func<T> a = state.Build(arguments[0]), b = state.Build(arguments[1]), c = state.Build(arguments[2]);
            return () => function(a(), b(), c());
        }

        /// <summary>
        /// Builds all arguments.
        /// </summary>
        public static Func<T>[] BuildAll<T>(this IFunctionState<T> state, IReadOnlyList<Node> arguments)
        {
            var result = new Func<T>[arguments.Count];
            for (var i = 0; i < result.Length; i++)
                result[i] = state.Build(arguments[i]);
            return result;
        }
    }
}
