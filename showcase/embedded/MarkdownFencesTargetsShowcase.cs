using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

/// <summary>
/// A markdown literal that demonstrates fenced blocks named by a target id: a
/// tree-sitter target in src/targets/.
/// </summary>
internal sealed class MarkdownFencesTargetsShowcase
{
    [StringSyntax("markdown")]
    public required string Manifest { get; init; }

    public static MarkdownFencesTargetsShowcase Create() => new()
    {
        Manifest = """
            # Target grammars

            A style rule is named by its target id:

            ```css
            a.link:hover {
              color: #ffffff;
              margin: 0 auto;
            }
            ```

            The same document may carry JSON:

            ```json
            {
              "service": "catalog",
              "replicas": 3,
              "tags": ["api", "edge"]
            }
            ```

            An XPath expression selects nodes:

            ```xpath
            //catalog/product[@status="active"]/title
            ```

            XQuery is a query language:

            ```xquery
            for $product in //catalog/product
            where $product/@status = "active"
            return $product/title
            ```

            XAML describes the view:

            ```xaml
            <Window x:Class="App.MainWindow"
                    xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation">
              <TextBlock Text="Hello" />
            </Window>
            ```

            C# is a general-purpose language:

            ```csharp
            public static int Add(int left, int right) => left + right;
            ```

            SPARQL queries a graph:

            ```sparql
            SELECT ?title
            WHERE {
              ?product a schema:Product ;
                        schema:name ?title ;
                        schema:offers ?offer .
            }
            ```

            KQL is the Kusto query language:

            ```kql
            StormEvents
            | where StartTime > ago(1d)
            | summarize count() by State
            ```

            PromQL queries metrics:

            ```promql
            sum(rate(http_requests_total{job="api"}[5m])) by (code)
            ```
            """,
    };
}
