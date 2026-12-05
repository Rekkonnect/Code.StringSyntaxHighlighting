package showcase.embedded;

import java.sql.Connection;
import java.sql.SQLException;
import org.jooq.DSLContext;

/**
 * Embedded SQL in Java, inferred from the callee: the JDBC statement methods
 * and jOOQ's {@code query} and {@code fetch}. A call site only applies when the
 * literal looks like a SQL statement, so a JPQL call such as
 * {@code createQuery} stays untouched.
 */
public final class JavaCallSiteShowcase {

    public void jdbc(Connection connection) throws SQLException {
        try (var insert = connection.prepareStatement("INSERT INTO audit (event) VALUES (?)")) {
            insert.setString(1, "report");
            insert.executeUpdate();
        }
        try (var statement = connection.createStatement()) {
            statement.executeUpdate("UPDATE audit SET seen = TRUE WHERE id = 42");
            try (var rows = statement.executeQuery("SELECT id, event FROM audit ORDER BY id")) {
                while (rows.next()) {
                    System.out.println(rows.getLong(1) + " " + rows.getString(2));
                }
            }
        }
    }

    public void jooq(DSLContext context) {
        context.fetch("SELECT id FROM audit WHERE seen = FALSE").into(Audit.class);
        context.query("DELETE FROM audit WHERE seen = TRUE").execute();
    }

    static final class Audit {
        long id;
    }
}
