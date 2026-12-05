package showcase.embedded

import org.jetbrains.exposed.sql.Database
import org.jetbrains.exposed.sql.Transaction

/**
 * Embedded SQL in Kotlin, inferred from the callee: Exposed's `exec` and the
 * JDBC statement methods. A call site only applies when the literal looks like
 * a SQL statement, and a value with a template hole is left alone.
 */
class KotlinCallSiteShowcase(private val database: Database) {

    fun archive(transaction: Transaction) {
        transaction.exec("UPDATE audit SET archived = TRUE WHERE seen_at < CURRENT_DATE")
        transaction.exec("""DELETE FROM audit WHERE archived = FALSE""")
    }

    fun record(connection: java.sql.Connection) {
        connection.prepareStatement("INSERT INTO audit (event) VALUES (?)").use { statement ->
            statement.setString(1, "archive")
            statement.executeUpdate()
        }
        connection.createStatement().use { statement ->
            statement.executeQuery("SELECT id, event FROM audit ORDER BY id").use { rows ->
                while (rows.next()) {
                    println("${rows.getLong(1)}: ${rows.getString(2)}")
                }
            }
        }
    }
}
