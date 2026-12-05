using System.Text.RegularExpressions;
using System.Xml.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace MatPerfekt.Compiler;

/// <summary>Order: Gruppe beim Sortieren, 0 zuerst. Insert: einzufügender Text, wenn er vom Namen abweicht.</summary>
public sealed record Suggestion(string Label, string Kind, int Order, string? Insert = null);
/// <summary>Parameters: Anfang und Ende jedes Parameters in Label.</summary>
public sealed record Signature(string Label, string? Doc, int[][] Parameters, string?[] ParameterDocs);
/// <summary>Antwort auf eine Anfrage des Editors; je nach Art sind andere Felder gefüllt.</summary>
public sealed record AssistResult(Suggestion[]? Items = null, Signature[]? Signatures = null, int Active = 0, int Parameter = 0, string? Text = null, string? Doc = null, int Start = 0, int Length = 0);

// IntelliSense für Skripte, Command Window und C#-Blöcke. Nur das semantische Modell von Roslyn:
// Workspaces und MEF brauchen Task.Run und blockieren in der single-threaded WebAssembly-Laufzeit.
public sealed partial class ScriptRunner
{
    private static readonly SymbolDisplayFormat Short = SymbolDisplayFormat.MinimallyQualifiedFormat
        .WithMemberOptions(SymbolDisplayMemberOptions.IncludeParameters | SymbolDisplayMemberOptions.IncludeType | SymbolDisplayMemberOptions.IncludeRef | SymbolDisplayMemberOptions.IncludeConstantValue);
    private static readonly SymbolDisplayFormat Parameter = Short.WithMiscellaneousOptions(SymbolDisplayMiscellaneousOptions.UseSpecialTypes | SymbolDisplayMiscellaneousOptions.EscapeKeywordIdentifiers);
    private static readonly string[] Keywords = ["var", "new", "if", "else", "for", "foreach", "in", "while", "do", "switch", "case", "default", "break", "continue", "return", "true", "false", "null",
        "double", "int", "bool", "string", "using", "try", "catch", "finally", "throw", "static", "class", "record", "struct", "public", "private", "override", "this", "is", "not", "and", "or", "const", "typeof", "nameof", "out", "ref", "params"];

    private static CSharpCompilation? scriptBase, blockBase;
    /// <summary>Symbole der letzten Vorschlagsliste, für Describe</summary>
    private ILookup<string, ISymbol>? offered;

    /// <summary>Die Verweise bleiben gebunden, neu ist je Anfrage nur der Quelltext.</summary>
    private static CSharpCompilation Base(bool blocks)
    {
        ref var cached = ref blocks ? ref blockBase : ref scriptBase;
        if (cached != null) return cached;
        cached = CSharpCompilation.Create("Assist", blocks ? BlockCompiler.ApiTrees() : [GlobalUsingsTree],
            blocks ? BlockCompiler.References : [.. BlockCompiler.References, .. Api().Refs],
            new CSharpCompilationOptions(blocks ? OutputKind.DynamicallyLinkedLibrary : OutputKind.ConsoleApplication, concurrentBuild: false));
        cached.GetSpecialType(SpecialType.System_Object);
        return cached;
    }

    /// <summary>kind: complete, signature oder hover. blocks: Quelltext mit C#-Blöcken statt eines Skripts.</summary>
    public AssistResult? Assist(string kind, string source, int position, bool blocks)
    {
        position = Math.Clamp(position, 0, source.Length);
        while (true)
        {
            var tree = CSharpSyntaxTree.ParseText(source, ParseOptions, ScriptFile);
            var compilation = Base(blocks).AddSyntaxTrees(blocks ? [tree] : [tree, WorkspaceFields(tree, all: true).Tree]);
            var model = compilation.GetSemanticModel(tree);
            var result = kind switch { "complete" => Complete(model, position), "signature" => Signatures(model, position), _ => Hover(model, position) };
            if (result != null || blocks) return result;
            // Vielleicht steht da eine MATLAB-Schreibweise wie inv(A)
            var better = MatlabNames(source, compilation, tree, model.GetDiagnostics());
            if (better == source) return null;
            source = better;
        }
    }

    /// <summary>Typ und Beschreibung eines Eintrags aus der letzten Vorschlagsliste.</summary>
    public AssistResult? Describe(string label)
    {
        var all = offered?[label].ToArray() ?? [];
        if (all.Length == 0) return null;
        var more = all.Length > 1 ? $" (+{all.Length - 1} Varianten)" : "";
        return new AssistResult(Text: all[0].ToDisplayString(Short) + more, Doc: all.Select(s => Doc(s)).FirstOrDefault(d => d != null));
    }

    /// <summary>Letztes Token, das vor der Position beginnt.</summary>
    private static SyntaxToken TokenBefore(SyntaxTree tree, int position)
    {
        var t = tree.GetRoot().FindToken(position);
        while (t.SpanStart >= position && !t.IsKind(SyntaxKind.None)) t = t.GetPreviousToken();
        return t;
    }

    private static bool IsWord(SyntaxToken t) => t.IsKind(SyntaxKind.IdentifierToken) || SyntaxFacts.IsKeywordKind(t.Kind());

    private AssistResult? Complete(SemanticModel model, int position)
    {
        var none = new AssistResult(Items: []);
        var tree = model.SyntaxTree;
        var left = TokenBefore(tree, position);
        if (position > 0 && tree.GetRoot().FindTrivia(position - 1) is var trivia && trivia.Kind() is SyntaxKind.SingleLineCommentTrivia or SyntaxKind.MultiLineCommentTrivia or SyntaxKind.SingleLineDocumentationCommentTrivia) return none;
        if (left.Kind() is SyntaxKind.InterpolatedStringTextToken or SyntaxKind.NumericLiteralToken && left.Span.End >= position) return none;
        if (left.Kind() is SyntaxKind.StringLiteralToken or SyntaxKind.CharacterLiteralToken && (left.Span.End > position || left.ContainsDiagnostics)) return none;
        if (IsWord(left) && left.Span.End >= position) left = left.GetPreviousToken();

        IEnumerable<ISymbol> found;
        ITypeSymbol? type = null;
        if (left.Kind() is SyntaxKind.DotToken)
        {
            var target = left.Parent switch
            {
                MemberAccessExpressionSyntax m => m.Expression,
                MemberBindingExpressionSyntax b => b.FirstAncestorOrSelf<ConditionalAccessExpressionSyntax>()?.Expression,
                // "A." vor der nächsten Zeile "x = 3" liest der Parser als Typname
                QualifiedNameSyntax q => SyntaxFactory.ParseExpression(q.Left.ToString(), options: ParseOptions),
                _ => null,
            };
            if (target is null or LiteralExpressionSyntax { RawKind: (int)SyntaxKind.NumericLiteralExpression }) return none;
            var speculative = left.Parent is QualifiedNameSyntax;
            var symbol = (speculative ? model.GetSpeculativeSymbolInfo(left.Parent!.SpanStart, target, SpeculativeBindingOption.BindAsExpression) : model.GetSymbolInfo(target)).Symbol;
            if (symbol is INamespaceOrTypeSymbol container)
                found = container is INamespaceSymbol ? model.LookupNamespacesAndTypes(position, container) : model.LookupStaticMembers(position, container);
            else
            {
                type = (speculative ? model.GetSpeculativeTypeInfo(left.Parent!.SpanStart, target, SpeculativeBindingOption.BindAsExpression) : model.GetTypeInfo(target)).Type;
                if (type is null or IErrorTypeSymbol) return null;
                found = model.LookupSymbols(position, type, includeReducedExtensionMethods: true).Where(s => !s.IsStatic && s is not ITypeSymbol);
            }
        }
        else if (left.IsKind(SyntaxKind.OverrideKeyword)) return Overrides(model, left);
        // Hier steht ein neuer Name
        else if (left.IsKind(SyntaxKind.IdentifierToken) && left.Text == "var") return none;
        else
        {
            found = model.LookupSymbols(position).Where(s => s.Name != "Program" && (s is not ILocalSymbol || s.DeclaringSyntaxReferences.All(d => d.Span.Start < position)));
            if (left.IsKind(SyntaxKind.NewKeyword)) found = found.Where(s => s is INamespaceOrTypeSymbol);
        }

        offered = found.Where(s => s.CanBeReferencedByName).ToLookup(s => s.Name);
        var items = offered.Select(g => new Suggestion(g.Key, Kind(g.First()), Order(g.First(), type != null)));
        if (!left.IsKind(SyntaxKind.DotToken) && !left.IsKind(SyntaxKind.NewKeyword)) items = items.Concat(Keywords.Select(k => new Suggestion(k, "keyword", 2)));
        return new AssistResult(Items: [.. items]);
    }

    private static string Kind(ISymbol s) => s switch
    {
        IMethodSymbol => "method",
        IPropertySymbol => "property",
        ILocalSymbol or IParameterSymbol => "variable",
        IFieldSymbol f => f.ContainingType?.TypeKind == TypeKind.Enum ? "enumMember" : f.ContainingType?.Name == "Program" ? "variable" : "field",
        INamespaceSymbol => "module",
        INamedTypeSymbol t => t.TypeKind switch { TypeKind.Struct => "struct", TypeKind.Interface => "interface", TypeKind.Enum => "enum", _ => "class" },
        _ => "field",
    };

    private static int Order(ISymbol s, bool member) =>
        s.ContainingType?.SpecialType is SpecialType.System_Object ? 4
        : member ? (s is IMethodSymbol { ReducedFrom: not null } ? 1 : 0)
        : s is INamespaceOrTypeSymbol ? 3 : Kind(s) == "variable" ? 0 : 1;

    private static AssistResult Overrides(SemanticModel model, SyntaxToken token)
    {
        var items = new Dictionary<string, Suggestion>();
        var type = token.Parent?.FirstAncestorOrSelf<ClassDeclarationSyntax>() is { } c ? model.GetDeclaredSymbol(c) : null;
        for (var b = type?.BaseType; b != null; b = b.BaseType)
            foreach (var m in b.GetMembers().OfType<IMethodSymbol>().Where(m => (m.IsVirtual || m.IsAbstract) && m.MethodKind == MethodKind.Ordinary && b.SpecialType != SpecialType.System_Object))
                items.TryAdd(m.Name, new Suggestion(m.Name, "method", 0, m.ToDisplayString(Short) + " { }"));
        return new AssistResult(Items: [.. items.Values]);
    }

    private static AssistResult? Signatures(SemanticModel model, int position)
    {
        var none = new AssistResult(Signatures: []);
        var list = TokenBefore(model.SyntaxTree, position).Parent?.AncestorsAndSelf().OfType<ArgumentListSyntax>()
            .FirstOrDefault(a => a.OpenParenToken.Span.End <= position && (a.CloseParenToken.IsMissing || position <= a.CloseParenToken.SpanStart));
        if (list == null) return none;
        IEnumerable<ISymbol> group = list.Parent switch
        {
            InvocationExpressionSyntax i => model.GetMemberGroup(i.Expression) is { Length: > 0 } g ? g : model.GetTypeInfo(i.Expression).Type is INamedTypeSymbol { DelegateInvokeMethod: { } d } ? [d] : [],
            BaseObjectCreationExpressionSyntax n => (model.GetTypeInfo(n).Type as INamedTypeSymbol)?.InstanceConstructors ?? [],
            _ => [],
        };
        var methods = group.OfType<IMethodSymbol>().OrderBy(m => m.Parameters.Length).ToArray();
        if (methods.Length == 0) return list.Parent is InvocationExpressionSyntax ? null : none;
        var index = list.Arguments.GetSeparators().Count(s => s.SpanStart < position);
        var chosen = list.Arguments.Count > 0 ? model.GetSymbolInfo(list.Parent!).Symbol : null;
        bool Fits(IMethodSymbol m) => index < Math.Max(1, m.Parameters.Length) || m.Parameters is [.., { IsParams: true }];
        var active = Array.FindIndex(methods, m => SymbolEqualityComparer.Default.Equals(m, chosen) && Fits(m));
        if (active < 0) active = Math.Max(0, Array.FindIndex(methods, m => Fits(m) && (m.Parameters.Length > 0 || list.Arguments.Count == 0)));
        var last = methods[active].Parameters;
        return new AssistResult(Signatures: [.. methods.Select(Signature)], Active: active, Parameter: last is [.., { IsParams: true }] ? Math.Min(index, last.Length - 1) : index);
    }

    private static Signature Signature(IMethodSymbol m)
    {
        var parts = m.Parameters.Select(p => p.ToDisplayString(Parameter)).ToArray();
        var head = m.MethodKind == MethodKind.Constructor ? m.ContainingType.ToDisplayString(Short) : $"{m.ReturnType.ToDisplayString(Short)} {m.Name}";
        var at = head.Length + 1;
        var spans = new int[parts.Length][];
        for (int i = 0; i < parts.Length; at += parts[i++].Length + 2) spans[i] = [at, at + parts[i].Length];
        return new Signature($"{head}({string.Join(", ", parts)})", Doc(m), spans, [.. m.Parameters.Select(p => Doc(m, p.Name))]);
    }

    private static AssistResult? Hover(SemanticModel model, int position)
    {
        var t = model.SyntaxTree.GetRoot().FindToken(position);
        if (!t.Span.Contains(position)) t = TokenBefore(model.SyntaxTree, position);
        if (!t.IsKind(SyntaxKind.IdentifierToken) || t.Span.End < position || t.Parent is not { } node) return new AssistResult();
        var info = model.GetSymbolInfo(node);
        var s = model.GetDeclaredSymbol(node) ?? info.Symbol ?? info.CandidateSymbols.FirstOrDefault();
        return s is null or IErrorTypeSymbol ? null : new AssistResult(Text: s.ToDisplayString(Short), Doc: Doc(s), Start: t.SpanStart, Length: t.Span.Length);
    }

    /// <summary>Kurzbeschreibung aus dem XML-Kommentar, ohne Auszeichnung.</summary>
    private static string? Doc(ISymbol s, string? parameter = null)
    {
        var xml = ((s as IMethodSymbol)?.ReducedFrom ?? s).OriginalDefinition.GetDocumentationCommentXml();
        if (string.IsNullOrWhiteSpace(xml)) return null;
        try
        {
            var e = XElement.Parse($"<d>{xml}</d>").Descendants(parameter == null ? "summary" : "param").FirstOrDefault(x => parameter == null || x.Attribute("name")?.Value == parameter);
            if (e == null) return null;
            foreach (var r in e.Descendants().Where(x => x.IsEmpty).ToArray())
                r.Value = r.Attribute("name")?.Value ?? r.Attribute("langword")?.Value ?? r.Attribute("cref")?.Value.Split('(')[0].Split('.', ':')[^1] ?? "";
            var text = Whitespace().Replace(e.Value, " ").Trim();
            return text == "" ? null : text;
        }
        catch (System.Xml.XmlException) { return null; }
    }

    /// <summary>XML-Kommentare der Skript-API, sonst fehlen sie nach dem Übersetzen.</summary>
    private sealed class ApiDocs(byte[] xml) : DocumentationProvider
    {
        private readonly Lazy<Dictionary<string, string>> members = new(() => XDocument.Load(new MemoryStream(xml)).Descendants("member").ToDictionary(m => m.Attribute("name")!.Value, m => m.ToString()));
        protected override string? GetDocumentationForSymbol(string id, System.Globalization.CultureInfo culture, CancellationToken cancel) => members.Value.GetValueOrDefault(id);
        public override bool Equals(object? other) => ReferenceEquals(this, other);
        public override int GetHashCode() => System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(this);
    }

    [GeneratedRegex(@"\s+")] private static partial Regex Whitespace();
}
