using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class JsonShowcase
{
    [StringSyntax("json")]
    public required string ServiceManifest { get; init; }

    public static JsonShowcase Create() => new()
    {
        ServiceManifest = """
            {
              "service": "catalog",
              "replicas": 3,
              "enabled": true,
              "maintenanceWindow": null,
              "tags": ["api", "edge"]
            }
            """,
    };
}
