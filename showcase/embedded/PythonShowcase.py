"""Reporting queries kept next to the code that runs them."""

# language=sql
REPORT_QUERY = """
SELECT region, COUNT(*) AS orders
FROM sales
WHERE created_at >= :since
GROUP BY region
ORDER BY orders DESC
"""

# language=sql
REGION_UPSERT = """
INSERT INTO regions (name)
VALUES (:name)
ON CONFLICT (name) DO NOTHING
"""


def build_where(column: str, value: str) -> str:
    # language=sql
    return f"""
SELECT *
FROM events
WHERE {column} = {value!r}
"""
