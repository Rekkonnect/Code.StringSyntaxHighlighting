using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class XamlShowcase
{
    [StringSyntax("xaml")]
    public required string MainWindow { get; init; }

    public static XamlShowcase Create() => new()
    {
        MainWindow = """
            <Window xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.MainWindow">
              <Grid>
                <TextBlock x:Name="Heading" Text="Products" />
                <TextBlock Text="{Binding Value}" />
                <TextBlock Text="{Binding Path=Items[0], Mode=TwoWay}" />
                <Border Background="{StaticResource Brush}">
                  <Button Content="{Binding Source={StaticResource Model}, Path=Title}" />
                </Border>
              </Grid>
            </Window>
            """,
    };
}
