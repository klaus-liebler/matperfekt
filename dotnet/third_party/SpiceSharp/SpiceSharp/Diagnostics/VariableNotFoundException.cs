using System;
using SpiceSharp.Simulations.Base;

namespace SpiceSharp.Diagnostics
{
    /// <summary>
    /// An exception that is thrown when a problem occurs trying to find a variable.
    /// </summary>
    public class VariableNotFoundException : SpiceSharpException
    {
        /// <summary>
        /// Gets the path that could not be found.
        /// </summary>
        public Reference Path { get; }

        /// <summary>
        /// Initializes a new instance of the <see cref="VariableNotFoundException"/> class.
        /// </summary>
        /// <param name="message">The message that describes the error.</param>
        public VariableNotFoundException(string message)
            : base(message)
        {
        }

        /// <summary>
        /// Initializes a new instance of the <see cref="VariableNotFoundException"/> class.
        /// </summary>
        /// <param name="message">The error message that explains the reason for the exception.</param>
        /// <param name="innerException">The exception that is the cause of the current exception, or a null reference (Nothing in Visual Basic) if no inner exception is specified.</param>
        public VariableNotFoundException(string message, Exception innerException)
            : base(message, innerException)
        {
        }

        /// <summary>
        /// Initializes a new instance of the <see cref="VariableNotFoundException"/> class.
        /// </summary>
        /// <param name="path">The hierarchical reference.</param>
        /// <param name="message">The message.</param>
        public VariableNotFoundException(Reference path, string message)
            : base(message)
        {
            Path = path;
        }

        /// <summary>
        /// Initializes a new instance of the <see cref="VariableNotFoundException"/> class.
        /// </summary>
        /// <param name="path">The hierarchical reference.</param>
        /// <param name="message">The message.</param>
        /// <param name="innerException">The inner exception.</param>
        public VariableNotFoundException(Reference path, string message, Exception innerException)
            : base(message, innerException)
        {
            Path = path;
        }

        /// <summary>
        /// Initializes a new instance of the <see cref="VariableNotFoundException"/> class.
        /// </summary>
        public VariableNotFoundException()
        {
            Path = default;
        }
    }
}
