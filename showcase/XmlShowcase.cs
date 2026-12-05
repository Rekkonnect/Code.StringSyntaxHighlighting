using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class XmlShowcase
{
    [StringSyntax("xml")]
    public required string Package { get; init; }

    public static XmlShowcase Create() => new()
    {
        Package = """
            <?xml version="1.0" encoding="utf-8"?>
            <package id="StringSyntax.Colorizer">
              <metadata>
                <title>StringSyntax Colorizer</title>
                <description>Embedded language highlighting for C# strings.</description>
              </metadata>
              <files>
                <file src="out/**" target="tools" />
              </files>
            </package>
            """,
    };
}
