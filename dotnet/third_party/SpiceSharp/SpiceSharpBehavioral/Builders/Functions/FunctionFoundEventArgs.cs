using SpiceSharp;
using SpiceSharpBehavioral.Parsers.Nodes;
using System;

namespace SpiceSharpBehavioral.Builders.Functions
{
    /// <summary>
    /// Event arguments for when a function has been found.
    /// </summary>
    /// <typeparam name="T">The value type.</typeparam>
    /// <seealso cref="EventArgs" />
    public class FunctionFoundEventArgs<T> : EventArgs
    {
        /// <summary>
        /// Gets the function.
        /// </summary>
        public FunctionNode Function { get; }

        /// <summary>
        /// Gets the state of the builder, to build the arguments of the function.
        /// </summary>
        public IFunctionState<T> State { get; }

        /// <summary>
        /// Gets or sets the delegate that evaluates the function. Set it to handle the function.
        /// </summary>
        public Func<T> Result { get; set; }

        /// <summary>
        /// Gets a value indicating whether the function has been handled (<see cref="Result"/> is set).
        /// </summary>
        public bool Created => Result != null;

        /// <summary>
        /// Initializes a new instance of the <see cref="FunctionFoundEventArgs{T}"/> class.
        /// </summary>
        /// <param name="function">The function.</param>
        /// <param name="state">The builder state.</param>
        public FunctionFoundEventArgs(FunctionNode function, IFunctionState<T> state)
        {
            Function = function.ThrowIfNull(nameof(function));
            State = state.ThrowIfNull(nameof(state));
        }
    }
}
