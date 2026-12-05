using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

/// <summary>A realistic authoring type with a markdown brief.</summary>
internal sealed class MarkdownShowcase
{
    [StringSyntax("markdown")]
    public required string Instructions { get; init; }

    public static MarkdownShowcase Create() => new()
    {
        Instructions = """
            # Roslyn Essentials

            Roslyn is **The .NET Compiler Platform**. It exposes the compiler as a
            set of services: syntax trees, semantic models, analyzers and code fixes.

            - **Analyzers** report diagnostics while you type.
            - **Code fixes** rewrite code through a `WorkspaceEdit`.
            - **Source generators** add code during compilation.

            See the [Roslyn SDK documentation](https://learn.microsoft.com/dotnet/csharp/roslyn-sdk/).
            """,
    };
}
