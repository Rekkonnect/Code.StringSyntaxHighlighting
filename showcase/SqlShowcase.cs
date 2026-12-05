using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class SqlShowcase
{
    [StringSyntax("sql")]
    public required string Query { get; init; }

    public static SqlShowcase Create() => new()
    {
        Query = """
            SELECT o.id, o.total, c.name
            FROM orders AS o
            JOIN customers AS c ON c.id = o.customer_id
            WHERE o.total > 100
              AND c.active = TRUE
            ORDER BY o.total DESC;
            """,
    };
}
