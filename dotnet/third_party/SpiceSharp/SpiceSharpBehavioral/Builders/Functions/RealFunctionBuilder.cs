using SpiceSharp;
using SpiceSharpBehavioral.Parsers.Nodes;
using System;

namespace SpiceSharpBehavioral.Builders.Functions
{
    /// <summary>
    /// A builder that turns an expression into a delegate returning a real value.
    /// </summary>
    /// <remarks>
    /// MatPerfekt: closures instead of IL (see <see cref="IFunctionState{T}"/>).
    /// </remarks>
    /// <seealso cref="IFunctionBuilder{T}" />
    public class RealFunctionBuilder : IFunctionBuilder<double>
    {
        /// <inheritdoc/>
        public double RelativeTolerance { get; set; } = 1e-6;

        /// <inheritdoc/>
        public double AbsoluteTolerance { get; set; } = 1e-12;

        /// <inheritdoc/>
        public event EventHandler<FunctionFoundEventArgs<double>> FunctionFound;

        /// <inheritdoc/>
        public event EventHandler<VariableFoundEventArgs<double>> VariableFound;

        /// <inheritdoc/>
        public Func<double> Build(Node expression) => new State(this).Build(expression);

        private sealed class State(RealFunctionBuilder builder) : IFunctionState<double>
        {
            public IFunctionBuilder<double> Builder => builder;

            public Func<double> Build(Node node)
            {
                switch (node)
                {
                    case BinaryOperatorNode bn:
                        {
                            Func<double> l = Build(bn.Left), r = Build(bn.Right);
                            switch (bn.NodeType)
                            {
                                case NodeTypes.Add: return () => l() + r();
                                case NodeTypes.Subtract: return () => l() - r();
                                case NodeTypes.Multiply: return () => l() * r();
                                case NodeTypes.Divide: return () => HelperFunctions.SafeDivide(l(), r());
                                case NodeTypes.Modulo: return () => l() % r();
                                case NodeTypes.GreaterThan: return () => l() > r() ? 1.0 : 0.0;
                                case NodeTypes.LessThan: return () => l() < r() ? 1.0 : 0.0;
                                case NodeTypes.GreaterThanOrEqual: return () => l() >= r() ? 1.0 : 0.0;
                                case NodeTypes.LessThanOrEqual: return () => l() <= r() ? 1.0 : 0.0;
                                case NodeTypes.Equals:
                                    {
                                        double rel = builder.RelativeTolerance, abs = builder.AbsoluteTolerance;
                                        return () => HelperFunctions.Equals(l(), r(), rel, abs) ? 1.0 : 0.0;
                                    }
                                case NodeTypes.NotEquals:
                                    {
                                        double rel = builder.RelativeTolerance, abs = builder.AbsoluteTolerance;
                                        return () => HelperFunctions.Equals(l(), r(), rel, abs) ? 0.0 : 1.0;
                                    }
                                case NodeTypes.And: return () => l() > 0.5 && r() > 0.5 ? 1.0 : 0.0;
                                case NodeTypes.Or: return () => l() > 0.5 || r() > 0.5 ? 1.0 : 0.0;
                                case NodeTypes.Xor: return () => (l() > 0.5) ^ (r() > 0.5) ? 1.0 : 0.0;
                                case NodeTypes.Pow: return () => HelperFunctions.Power(l(), r());
                            }
                            break;
                        }

                    case ConstantNode cn:
                        {
                            var value = cn.Literal;
                            return () => value;
                        }

                    case UnaryOperatorNode un:
                        {
                            var a = Build(un.Argument);
                            switch (un.NodeType)
                            {
                                case NodeTypes.Plus: return a;
                                case NodeTypes.Minus: return () => -a();
                                case NodeTypes.Not: return () => a() <= 0.5 ? 1.0 : 0.0;
                            }
                            break;
                        }

                    case FunctionNode fn:
                        {
                            var args = new FunctionFoundEventArgs<double>(fn, this);
                            builder.FunctionFound?.Invoke(this, args);
                            if (!args.Created)
                                throw new SpiceSharpException($"Unrecognized function {fn.Name}");
                            return args.Result;
                        }

                    case VariableNode vn:
                        {
                            var args = new VariableFoundEventArgs<double>(vn);
                            builder.VariableFound?.Invoke(this, args);
                            if (args.Variable == null)
                                throw new SpiceSharpException($"Unrecognized variable {vn.Name}");
                            var variable = args.Variable;
                            return () => variable.Value;
                        }

                    case TernaryOperatorNode tn:
                        {
                            Func<double> c = Build(tn.Condition), t = Build(tn.IfTrue), f = Build(tn.IfFalse);
                            return () => c() > 0.5 ? t() : f();
                        }
                }
                throw new Exception("Unrecognized node {0}".FormatString(node));
            }
        }
    }
}
