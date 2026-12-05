using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

/// <summary>
/// A C# literal that demonstrates the csharp target: a snippet of C# named by
/// its id, coloured by the tree-sitter C# grammar.
/// </summary>
internal sealed class CSharpShowcase
{
    [StringSyntax("csharp")]
    public required string Source { get; init; }

    public static CSharpShowcase Create() => new()
    {
        Source = """
            using System.Collections.Generic;
            using System.Linq;

            namespace Catalog;

            /// <summary>Lists the names of the active products.</summary>
            public sealed class ProductQuery
            {
                private readonly int _limit = 25;

                public IEnumerable<string> Names(IEnumerable<Product> products) =>
                    products.Where(p => p.IsActive).Take(_limit).Select(p => p.Name);
            }
            """,
    };
}
