using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Linq;
using System.Text;

namespace SpiceSharpGenerator
{
    /// <summary>
    /// MatPerfekt: generates the property <c>ParameterSets</c> for every class that derives from <c>ParameterSetCollection</c>
    /// and implements one or more <c>IParameterized&lt;P&gt;</c> (directly or through an interface).
    /// </summary>
    /// <remarks>
    /// Spice# found these interfaces at run time by reflection (<c>Type.GetInterfaces()</c>, <c>GetProperty("Parameters")</c>).
    /// The compiler knows them already, so the list is written into the class here. The class (and any class it is nested
    /// in) must be partial; otherwise the generator reports SSG0001 as an error. A class that overrides <c>ParameterSets</c>
    /// itself is left alone.
    /// </remarks>
    [Generator]
    public class ParameterSetsGenerator : IIncrementalGenerator
    {
        private const string ParameterSetCollection = "SpiceSharp.ParameterSets.ParameterSetCollection";
        private const string Parameterized = "SpiceSharp.ParameterSets.IParameterized`1";

        private static readonly DiagnosticDescriptor NotPartial = new(
            "SSG0001",
            "Class must be partial",
            "'{0}' implements IParameterized<P> and must be declared partial (also any class it is nested in), so that its ParameterSets can be generated",
            "SpiceSharp",
            DiagnosticSeverity.Error,
            isEnabledByDefault: true);

        /// <inheritdoc/>
        public void Initialize(IncrementalGeneratorInitializationContext context)
        {
            var classes = context.SyntaxProvider.CreateSyntaxProvider(
                static (node, _) => node is ClassDeclarationSyntax cds && cds.BaseList != null,
                static (ctx, ct) => ctx.SemanticModel.GetDeclaredSymbol((ClassDeclarationSyntax)ctx.Node, ct))
                .Where(static s => s != null);
            var input = classes.Collect().Combine(context.CompilationProvider);
            context.RegisterSourceOutput(input, static (spc, pair) => Execute(spc, pair.Left, pair.Right));
        }

        private static void Execute(SourceProductionContext context, ImmutableArray<INamedTypeSymbol> symbols, Compilation compilation)
        {
            var collection = compilation.GetTypeByMetadataName(ParameterSetCollection);
            var parameterized = compilation.GetTypeByMetadataName(Parameterized);
            if (collection == null || parameterized == null)
                return;
            var done = new HashSet<INamedTypeSymbol>(SymbolEqualityComparer.Default);
            foreach (var symbol in symbols)
            {
                if (!done.Add(symbol))
                    continue;
                if (!DerivesFrom(symbol, collection))
                    continue;
                var inherited = new HashSet<INamedTypeSymbol>(
                    symbol.BaseType?.AllInterfaces ?? ImmutableArray<INamedTypeSymbol>.Empty, SymbolEqualityComparer.Default);
                var own = symbol.AllInterfaces
                    .Where(i => SymbolEqualityComparer.Default.Equals(i.OriginalDefinition, parameterized) && !inherited.Contains(i))
                    .ToList();
                if (own.Count == 0)
                    continue;
                if (symbol.GetMembers("ParameterSets").Any(m => m is IPropertySymbol))
                    continue;
                if (!IsPartial(symbol))
                {
                    context.ReportDiagnostic(Diagnostic.Create(NotPartial, symbol.Locations.FirstOrDefault(), symbol.ToDisplayString()));
                    continue;
                }
                context.AddSource(HintName(symbol), Generate(symbol, own));
            }
        }

        private static bool DerivesFrom(INamedTypeSymbol symbol, INamedTypeSymbol baseType)
        {
            for (var t = symbol.BaseType; t != null; t = t.BaseType)
            {
                if (SymbolEqualityComparer.Default.Equals(t, baseType))
                    return true;
            }
            return false;
        }

        private static bool IsPartial(INamedTypeSymbol symbol)
        {
            for (var t = symbol; t != null; t = t.ContainingType)
            {
                foreach (var reference in t.DeclaringSyntaxReferences)
                {
                    if (reference.GetSyntax() is TypeDeclarationSyntax tds && !tds.Modifiers.Any(SyntaxKind.PartialKeyword))
                        return false;
                }
            }
            return true;
        }

        private static string HintName(INamedTypeSymbol symbol)
        {
            var name = symbol.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat).Replace("global::", "");
            var sb = new StringBuilder();
            foreach (var c in name)
                sb.Append(char.IsLetterOrDigit(c) || c == '.' ? c : '_');
            return sb.Append(".ParameterSets.g.cs").ToString();
        }

        private static string Generate(INamedTypeSymbol symbol, List<INamedTypeSymbol> interfaces)
        {
            var sb = new StringBuilder();
            sb.AppendLine("// <auto-generated/> SpiceSharpGenerator.ParameterSetsGenerator");
            var containers = new Stack<INamedTypeSymbol>();
            for (var t = symbol; t != null; t = t.ContainingType)
                containers.Push(t);
            var ns = symbol.ContainingNamespace;
            var indent = "";
            if (ns != null && !ns.IsGlobalNamespace)
            {
                sb.Append("namespace ").AppendLine(ns.ToDisplayString());
                sb.AppendLine("{");
                indent = "    ";
            }
            var depth = 0;
            foreach (var t in containers)
            {
                var name = t.Name;
                if (t.TypeParameters.Length > 0)
                    name += "<" + string.Join(", ", t.TypeParameters.Select(p => p.Name)) + ">";
                sb.Append(indent).Append("partial ").Append(t.TypeKind == TypeKind.Struct ? "struct " : "class ").AppendLine(name);
                sb.Append(indent).AppendLine("{");
                indent += "    ";
                depth++;
            }
            sb.Append(indent).AppendLine("/// <inheritdoc/>");
            sb.Append(indent).AppendLine("public override global::System.Collections.Generic.IEnumerable<global::SpiceSharp.ParameterSets.IParameterSet> ParameterSets");
            sb.Append(indent).AppendLine("{");
            sb.Append(indent).AppendLine("    get");
            sb.Append(indent).AppendLine("    {");
            sb.Append(indent).AppendLine("        foreach (var ps in base.ParameterSets)");
            sb.Append(indent).AppendLine("            yield return ps;");
            foreach (var i in interfaces)
                sb.Append(indent).Append("        yield return ((").Append(i.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat)).AppendLine(")this).Parameters;");
            sb.Append(indent).AppendLine("    }");
            sb.Append(indent).AppendLine("}");
            for (var k = 0; k < depth; k++)
            {
                indent = indent.Substring(4);
                sb.Append(indent).AppendLine("}");
            }
            if (ns != null && !ns.IsGlobalNamespace)
                sb.AppendLine("}");
            return sb.ToString();
        }
    }
}
