using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class XQueryShowcase
{
    [StringSyntax("xquery")]
    public required string InStockProducts { get; init; }

    public static XQueryShowcase Create() => new()
    {
        InStockProducts = """
            (: active products :)
            declare variable $label as xs:string := "item";
            declare function local:render($product) { <title>{$product/title/text()}</title> };
            for $product in //catalog/product
            where $product/stock > 0
            order by $product/title
            return <item id="1">{ $label, local:render($product) }</item>
            """,
    };
}
