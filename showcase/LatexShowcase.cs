using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

internal sealed class LatexShowcase
{
    [StringSyntax("latex")]
    public required string Document { get; init; }

    public static LatexShowcase Create() => new()
    {
        Document = """
            \section{Embedded languages}

            A string literal can contain a small document. The compiler does not
            parse it, but the editor can still color it.

            \begin{itemize}
              \item Markdown for prose.
              \item \textbf{LaTeX} for math: $E = mc^2$.
            \end{itemize}
            """,
    };
}
