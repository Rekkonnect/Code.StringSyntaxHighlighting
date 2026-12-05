package showcase.embedded;

import java.sql.Connection;
import java.sql.SQLException;

/**
 * Embedded SQL in Java, denoted by a `language=` directive comment.
 *
 * The directive applies to the literal that follows it, so both a text block
 * and a single-line literal can name their language.
 */
public final class JavaDirectiveShowcase {

    private final Connection connection;

    public JavaDirectiveShowcase(Connection connection) {
        this.connection = connection;
    }

    public void report() throws SQLException {
        // language=sql
        var sql = """
                SELECT id, name, created_at
                FROM customers
                WHERE created_at >= ?
                ORDER BY name
                """;
        try (var statement = connection.prepareStatement(sql)) {
            statement.setTimestamp(1, java.sql.Timestamp.valueOf("2024-01-01 00:00:00"));
            statement.executeQuery();
        }
    }

    // language=sql
    private static final String COUNT_CUSTOMERS = "SELECT COUNT(*) FROM customers";
}
