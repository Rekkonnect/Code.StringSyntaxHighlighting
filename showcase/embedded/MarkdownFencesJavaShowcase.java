package showcase.embedded;

/**
 * A Java text block that holds a markdown document with a fenced Java block.
 *
 * The fence's info string names the grammar, so the Java code inside the
 * markdown literal is highlighted as Java even though the literal itself is
 * plain markdown.
 */
public final class MarkdownFencesJavaShowcase {

    private MarkdownFencesJavaShowcase() {
    }

    public static String readme() {
        return """
                # Fenced code in markdown

                A Java fence highlights as Java:

                ```java
                public final class Sample {
                    private final String name;

                    public Sample(String name) {
                        this.name = name;
                    }

                    public String greeting() {
                        return "hello " + name;
                    }
                }
                ```

                ```json
                {"name": "sample", "count": 1}
                ```
                """;
    }
}
