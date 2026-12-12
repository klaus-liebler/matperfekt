using System;

namespace SpiceSharp.Diagnostics
{
    /// <summary>
    /// Exception thrown when a parameter cannot be found.
    /// </summary>
    /// <seealso cref="SpiceSharpException" />
    public class ParameterNotFoundException : SpiceSharpException
    {
        /// <summary>
        /// Gets the source.
        /// </summary>
        /// <value>
        /// The source.
        /// </value>
        public virtual object ParameterizedObject { get; } = null;

        /// <summary>
        /// Gets the type of the parameter.
        /// </summary>
        /// <value>
        /// The type of the parameter.
        /// </value>
        public virtual Type ParameterType { get; } = typeof(void);

        /// <summary>
        /// Gets the name of the parameter.
        /// </summary>
        /// <value>
        /// The name of the parameter.
        /// </value>
        public string ParameterName { get; } = "";

        /// <summary>
        /// Initializes a new instance of the <see cref="ParameterNotFoundException"/> class.
        /// </summary>
        /// <param name="source">The source.</param>
        /// <param name="name">The name.</param>
        /// <param name="type">The type.</param>
        public ParameterNotFoundException(object source, string name, Type type)
            : base(Properties.Resources.Parameters_NotFoundNamed.FormatString(name, type.Name, source))
        {
            ParameterizedObject = source;
            ParameterType = type;
            ParameterName = name;
        }

        /// <summary>
        /// Initializes a new instance of the <see cref="ParameterNotFoundException"/> class.
        /// </summary>
        /// <param name="source">The source.</param>
        /// <param name="type">The type.</param>
        public ParameterNotFoundException(object source, Type type)
            : base(Properties.Resources.Parameters_NotFoundTyped.FormatString(type.Name, source))
        {
            ParameterizedObject = source;
            ParameterType = type;
            ParameterName = null;
        }

        /// <summary>
        /// Initializes a new instance of the <see cref="ParameterNotFoundException"/> class.
        /// </summary>
        public ParameterNotFoundException()
        {
        }

        /// <summary>
        /// Initializes a new instance of the <see cref="ParameterNotFoundException"/> class.
        /// </summary>
        /// <param name="message">The message that describes the error.</param>
        public ParameterNotFoundException(string message) : base(message)
        {
        }

        /// <summary>
        /// Initializes a new instance of the <see cref="ParameterNotFoundException"/> class.
        /// </summary>
        /// <param name="message">The error message that explains the reason for the exception.</param>
        /// <param name="innerException">The exception that is the cause of the current exception, or a null reference (Nothing in Visual Basic) if no inner exception is specified.</param>
        public ParameterNotFoundException(string message, Exception innerException) : base(message, innerException)
        {
        }
    }
}
