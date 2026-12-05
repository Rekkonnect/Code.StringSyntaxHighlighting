using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class JsonPointerShowcase
{
    [StringSyntax("jsonpointer")]
    public required string BicycleColor { get; init; }

    [StringSyntax("jsonpointer")]
    public required string FirstAuthor { get; init; }

    [StringSyntax("jsonpointer")]
    public required string SlashedKey { get; init; }

    public static JsonPointerShowcase Create() => new()
    {
        BicycleColor = """
            /store/bicycle/color
            """,
        FirstAuthor = """
            /store/book/0/author
            """,
        SlashedKey = """
            /config/keys/a~1b
            """,
    };
}
