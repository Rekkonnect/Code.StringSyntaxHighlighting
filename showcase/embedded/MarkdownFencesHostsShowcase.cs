using System.Diagnostics.CodeAnalysis;

namespace StringSyntax.Showcase;

/// <summary>
/// A markdown literal that demonstrates fenced blocks named by a host grammar:
/// a tree-sitter grammar with a shipped highlight query.
/// </summary>
internal sealed class MarkdownFencesHostsShowcase
{
    [StringSyntax("markdown")]
    public required string Notes { get; init; }

    public static MarkdownFencesHostsShowcase Create() => new()
    {
        Notes = """
            # Host grammars

            Java:

            ```java
            public class Catalog {
                private final int replicas;
                public Catalog(int replicas) { this.replicas = replicas; }
            }
            ```

            Kotlin:

            ```kotlin
            data class Catalog(val replicas: Int)
            fun describe(catalog: Catalog) = "catalog with ${catalog.replicas} replicas"
            ```

            Python:

            ```python
            from dataclasses import dataclass
            @dataclass
            class Catalog:
                replicas: int
            ```

            Ruby:

            ```ruby
            class Catalog
              attr_reader :replicas

              def initialize(replicas)
                @replicas = replicas
              end
            end
            ```

            JavaScript:

            ```javascript
            function describe(catalog) {
              return `catalog with ${catalog.replicas} replicas`;
            }
            ```

            TypeScript:

            ```typescript
            interface Catalog { replicas: number; tags: string[] }
            function describe(catalog: Catalog): string {
              return `catalog with ${catalog.replicas} replicas`;
            }
            ```

            Go:

            ```go
            package main
            type Catalog struct {
                Replicas int
            }
            ```

            Rust:

            ```rust
            struct Catalog { replicas: u32 }
            fn describe(c: &Catalog) -> String { format!("{}", c.replicas) }
            ```

            Elixir:

            ```elixir
            defmodule Catalog do
              def describe(%Catalog{replicas: replicas}) do
                "catalog with #{replicas} replicas"
              end
            end
            ```

            XML:

            ```xml
            <catalog replicas="3">
              <tag>api</tag>
              <tag>edge</tag>
            </catalog>
            ```
            """,
    };
}
