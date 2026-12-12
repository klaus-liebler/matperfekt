using SpiceSharp;
using SpiceSharpBehavioral.Parsers.Nodes;
using System;
using System.Numerics;

namespace SpiceSharpBehavioral.Builders.Functions
{
    /// <summary>
    /// A builder that turns an expression into a delegate returning a complex value.
    /// </summary>
    /// <remarks>
    /// MatPerfekt: closures instead of IL (see <see cref="IFunctionState{T}"/>). Comparisons and logic use the real part.
    /// </remarks>
    /// <seealso cref="IFunctionBuilder{T}" />
    public class ComplexFunctionBuilder : IFunctionBuilder<Complex>
    {
        /// <inheritdoc/>
        public double RelativeTolerance { get; set; } = 1e-6;

        /// <inheritdoc/>
        public double AbsoluteTolerance { get; set; } = 1e-12;

        /// <inheritdoc/>
        public event EventHandler<FunctionFoundEventArgs<Complex>> FunctionFound;

        /// <inheritdoc/>
        public event EventHandler<VariableFoundEventArgs<Complex>> VariableFound;

        /// <inheritdoc/>
        public Func<Complex> Build(Node expression) => new State(this).Build(expression);

        private static Complex Bool(bool b) => b ? Complex.One : Complex.Zero;

        private sealed class State(ComplexFunctionBuilder builder) : IFunctionState<Complex>
        {
            public IFunctionBuilder<Complex> Builder => builder;

            public Func<Complex> Build(Node node)
            {
                switch (node)
                {
                    case BinaryOperatorNode bn:
                        {
                            Func<Complex> l = Build(bn.Left), r = Build(bn.Right);
                            switch (bn.NodeType)
                            {
                                case NodeTypes.Add: return () => l() + r();
                                case NodeTypes.Subtract: return () => l() - r();
                                case NodeTypes.Multiply: return () => l() * r();
                                case NodeTypes.Divide: return () => HelperFunctions.SafeDivide(l(), r());
                                case NodeTypes.Modulo: return () => new Complex(l().Real % r().Real, 0.0);
                                case NodeTypes.GreaterThan: return () => Bool(l().Real > r().Real);
                                case NodeTypes.LessThan: return () => Bool(l().Real < r().Real);
                                case NodeTypes.GreaterThanOrEqual: return () => Bool(l().Real >= r().Real);
                                case NodeTypes.LessThanOrEqual: return () => Bool(l().Real <= r().Real);
                                case NodeTypes.Equals:
                                    {
                                        double rel = builder.RelativeTolerance, abs = builder.AbsoluteTolerance;
                                        return () => Bool(HelperFunctions.Equals(l(), r(), rel, abs));
                                    }
                                case NodeTypes.NotEquals:
                                    {
                                        double rel = builder.RelativeTolerance, abs = builder.AbsoluteTolerance;
                                        return () => Bool(!HelperFunctions.Equals(l(), r(), rel, abs));
                                    }
                                case NodeTypes.And: return () => Bool(l().Real > 0.5 && r().Real > 0.5);
                                case NodeTypes.Or: return () => Bool(l().Real > 0.5 || r().Real > 0.5);
                                case NodeTypes.Xor: return () => Bool((l().Real > 0.5) ^ (r().Real > 0.5));
                                case NodeTypes.Pow: return () => HelperFunctions.Power(l(), r());
                            }
                            break;
                        }

                    case ConstantNode cn:
                        {
                            var value = new Complex(cn.Literal, 0.0);
                            return () => value;
                        }

                    case UnaryOperatorNode un:
                        {
                            var a = Build(un.Argument);
                            switch (un.NodeType)
                            {
                                case NodeTypes.Plus: return a;
                                case NodeTypes.Minus: return () => -a();
                                case NodeTypes.Not: return () => Bool(a().Real <= 0.5);
                            }
                            break;
                        }

                    case FunctionNode fn:
                        {
                            var args = new FunctionFoundEventArgs<Complex>(fn, this);
                            builder.FunctionFound?.Invoke(this, args);
                            if (!args.Created)
                                throw new SpiceSharpException($"Unrecognized function {fn.Name}");
                            return args.Result;
                        }

                    case VariableNode vn:
                        {
                            var args = new VariableFoundEventArgs<Complex>(vn);
                            builder.VariableFound?.Invoke(this, args);
                            if (args.Variable == null)
                                throw new SpiceSharpException($"Unrecognized variable {vn.Name}");
                            var variable = args.Variable;
                            return () => variable.Value;
                        }

                    case TernaryOperatorNode tn:
                        {
                            Func<Complex> c = Build(tn.Condition), t = Build(tn.IfTrue), f = Build(tn.IfFalse);
                            return () => c().Real > 0.5 ? t() : f();
                        }
                }
                throw new Exception("Unrecognized node {0}".FormatString(node));
            }
        }
    }
}
