using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class ToonShowcase
{
    [StringSyntax("toon")]
    public required string Payload { get; init; }

    public static ToonShowcase Create() => new()
    {
        Payload = """
            # compact order payload
            order:
              id: 42
              customer: Ada
              active: true
            items[2]{sku,qty,price}:
              A1,2,9.99
              B2,1,14.5
            """,
    };
}
