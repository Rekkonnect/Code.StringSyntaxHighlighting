using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class CodeQLShowcase
{
    [StringSyntax("codeql")]
    public required string Query { get; init; }

    public static CodeQLShowcase Create() => new()
    {
        Query = """
            import csharp

            from Method method
            where method.getName().matches("%Async")
              and not method.isAbstract()
            select method, "async method without an await"
            """,
    };
}
