using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class TomlShowcase
{
    [StringSyntax("toml")]
    public required string Configuration { get; init; }

    public static TomlShowcase Create() => new()
    {
        Configuration = """
            # authoring service
            [server]
            host = "localhost"
            port = 8080
            enabled = true

            [[features]]
            name = "markdown"
            stable = true

            [[features]]
            name = "yaml"
            stable = true
            """,
    };
}
