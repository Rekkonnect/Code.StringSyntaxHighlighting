using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class GraphQLShowcase
{
    [StringSyntax("graphql")]
    public required string Query { get; init; }

    public static GraphQLShowcase Create() => new()
    {
        Query = """
            query OrderDetails($id: ID!) {
              order(id: $id) {
                id
                total
                customer {
                  name
                  email
                }
                lines(first: 10) {
                  sku
                  quantity
                }
              }
            }
            """,
    };
}
