package showcase.embedded;

import java.sql.Connection;
import java.sql.SQLException;
import org.intellij.lang.annotations.Language;

/**
 * Embedded SQL in Java, denoted by an {@code @Language} annotation on the
 * declaration that holds the literal.
 */
public final class JavaAnnotationShowcase {

    @Language("SQL")
    private static final String BY_FIELD = """
            SELECT id, name
            FROM customers
            WHERE id = ?
            """;

    private final Connection connection;

    public JavaAnnotationShowcase(Connection connection) {
        this.connection = connection;
    }

    public String nameOf(long id) throws SQLException {
        try (var statement = connection.prepareStatement(BY_FIELD)) {
            statement.setLong(1, id);
            try (var rows = statement.executeQuery()) {
                return rows.next() ? rows.getString(2) : null;
            }
        }
    }
}
