namespace StringSyntax.Showcase;

/// <summary>A string with no StringSyntax attribute, used by the integration test.</summary>
internal sealed class PlainShowcase
{
    public required string Text { get; init; }

    public static PlainShowcase Create() => new()
    {
        Text = "This string has no StringSyntax attribute.",
    };
}
