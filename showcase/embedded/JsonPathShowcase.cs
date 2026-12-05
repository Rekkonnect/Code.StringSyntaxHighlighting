using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class JsonPathShowcase
{
    [StringSyntax("jsonpath")]
    public required string CheapTitles { get; init; }

    [StringSyntax("jsonpath")]
    public required string AllAuthors { get; init; }

    [StringSyntax("jsonpath")]
    public required string BookCount { get; init; }

    public static JsonPathShowcase Create() => new()
    {
        CheapTitles = """
            $.store.book[?(@.price < 10)].title
            """,
        AllAuthors = """
            $..author
            """,
        BookCount = """
            length(@.store.book)
            """,
    };
}
