using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class SparqlShowcase
{
    [StringSyntax("sparql")]
    public required string Query { get; init; }

    public static SparqlShowcase Create() => new()
    {
        Query = """
            PREFIX ex: <http://example.org/>
            SELECT ?s WHERE { ?s ex:p "x" . } LIMIT 10 # note
            """,
    };
}
