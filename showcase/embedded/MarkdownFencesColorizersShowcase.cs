using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

/// <summary>
/// A markdown literal that demonstrates fenced blocks named by a hand-written
/// colorizer: the small tokenizers in src/syntaxes/.
/// </summary>
internal sealed class MarkdownFencesColorizersShowcase
{
    [StringSyntax("markdown")]
    public required string Reference { get; init; }

    public static MarkdownFencesColorizersShowcase Create() => new()
    {
        Reference = """
            # Hand-written colorizers

            YAML:

            ```yaml
            service: catalog
            replicas: 3
            enabled: true
            maintenanceWindow: null
            tags:
              - api
              - edge
            ```

            TOML:

            ```toml
            [server]
            host = "localhost"
            port = 8080
            enabled = true
            tags = ["a", "b"]
            ```

            SQL:

            ```sql
            SELECT id, name FROM users
            WHERE id = 1 AND name = 'Ada'
            ORDER BY name;
            ```

            GraphQL:

            ```graphql
            query GetUser($id: ID!) {
              user(id: $id) {
                name
                posts(first: 3) { title }
              }
            }
            ```

            CodeQL:

            ```codeql
            from Method m
            where m.getName() = "x" and m.isPublic()
            select m
            ```

            LaTeX:

            ```latex
            \section{Intro}
            Text with $x^2$ and \textbf{bold}.
            \begin{itemize}
            \item one
            \end{itemize}
            ```

            TOON:

            ```toon
            name: Ada
            tags[3]: admin,ops,dev
            items[2]{sku,qty,price}:
              A1,2,9.99
              B2,1,14.5
            ```

            Markdown:

            ```markdown
            Title
            =====

            A paragraph with **bold** text.
            ```
            """,
    };
}
