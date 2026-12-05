using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class PromqlShowcase
{
    [StringSyntax("promql")]
    public required string Query { get; init; }

    public static PromqlShowcase Create() => new()
    {
        Query = """
            sum(rate(http_requests_total{job="api"}[5m])) by (job)
            """,
    };
}
