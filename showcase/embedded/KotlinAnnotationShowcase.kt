package showcase.embedded

import org.intellij.lang.annotations.Language

/**
 * Embedded SQL in Kotlin, denoted by an {@code @Language} annotation on the
 * property that holds the literal.
 */
class KotlinAnnotationShowcase {

    @Language("SQL")
    private val ordersByCustomer = """
        SELECT name, COUNT(*) AS orders
        FROM orders
        WHERE customer_id = ?
        GROUP BY name
        ORDER BY orders DESC
    """.trimIndent()

    fun names(connection: java.sql.Connection, customerId: Long): List<String> {
        connection.prepareStatement(ordersByCustomer).use { statement ->
            statement.setLong(1, customerId)
            statement.executeQuery().use { rows ->
                val names = mutableListOf<String>()
                while (rows.next()) {
                    names.add(rows.getString(1))
                }
                return names
            }
        }
    }
}
