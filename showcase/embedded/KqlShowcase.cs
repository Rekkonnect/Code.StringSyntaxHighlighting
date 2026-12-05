using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class KqlShowcase
{
    [StringSyntax("kql")]
    public required string Query { get; init; }

    public static KqlShowcase Create() => new()
    {
        Query = """
            StormEvents
            | where State == "TEXAS"
            | project State
            """,
    };
}
