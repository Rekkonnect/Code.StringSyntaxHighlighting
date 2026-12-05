package showcase.embedded

import java.sql.Connection

/**
 * Embedded SQL in Kotlin, denoted by a `language=` directive comment.
 *
 * Both the raw string and the single-line literal carry the directive on the
 * line above them.
 */
class KotlinDirectiveShowcase(private val connection: Connection) {

    fun firstCustomerName(): String? {
        // language=sql
        val sql = """
            SELECT id, name, created_at
            FROM customers
            WHERE created_at >= ?
            ORDER BY name
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.setTimestamp(1, java.sql.Timestamp.valueOf("2024-01-01 00:00:00"))
            statement.executeQuery().use { rows ->
                return if (rows.next()) rows.getString("name") else null
            }
        }
    }

    // language=sql
    private val countCustomers = "SELECT COUNT(*) FROM customers"
}
