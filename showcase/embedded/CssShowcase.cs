using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class CssShowcase
{
    [StringSyntax("css")]
    public required string Stylesheet { get; init; }

    public static CssShowcase Create() => new()
    {
        Stylesheet = """
            /* inline link styling */
            a.link:hover {
              color: #ffffff;
              margin: 0 auto;
              padding: 4px 12px;
            }
            """,
    };
}
