using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

/// <summary>
/// A markdown literal whose fenced code blocks name the grammar to use. Each
/// fence's info string picks a target or a grammar with a highlight query.
/// </summary>
internal sealed class MarkdownFencesShowcase
{
    [StringSyntax("markdown")]
    public required string Instructions { get; init; }

    public static MarkdownFencesShowcase Create() => new()
    {
        Instructions = """
            # Deployment notes

            The service is described by the manifest below.

            ```yaml
            service: catalog
            replicas: 3
            enabled: true
            maintenanceWindow: null
            tags:
              - api
              - edge
            ```

            The health endpoint returns a JSON document:

            ```json
            {
              "service": "catalog",
              "replicas": 3,
              "enabled": true,
              "tags": ["api", "edge"]
            }
            ```

            ```css
            a.link:hover { color: #fff; margin: 0 auto; }
            ```

            ```sql
            select * from catalog where enabled = true;
            ```

            ```cobol
            DISPLAY "not a supported grammar".
            ```
            """,
    };
}
