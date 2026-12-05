using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class XPathShowcase
{
    [StringSyntax("xpath")]
    public required string ActiveProductTitles { get; init; }

    public static XPathShowcase Create() => new()
    {
        ActiveProductTitles = """
            count(//catalog/product[@status="active"]/title) > 0
            """,
    };
}
