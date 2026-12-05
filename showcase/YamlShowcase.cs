using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class YamlShowcase
{
    [StringSyntax("yaml")]
    public required string Deployment { get; init; }

    public static YamlShowcase Create() => new()
    {
        Deployment = """
            # checkout service
            apiVersion: apps/v1
            kind: Deployment
            metadata:
              name: checkout
              labels:
                app: checkout
            spec:
              replicas: 3
              template:
                spec:
                  containers:
                    - name: checkout
                      image: registry.example/checkout:1.4.2
                      ports:
                        - containerPort: 8080
            """,
    };
}
