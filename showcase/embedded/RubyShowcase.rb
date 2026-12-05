# A query denoted by a directive comment.
# language=sql
REPORT_SQL = "SELECT region, COUNT(*) AS orders FROM sales GROUP BY region"

# The same query as a plain string, with escapes decoded before highlighting.
# language=sql
DETAIL_SQL = "SELECT *\nFROM sales\nWHERE region = 'emea'"
