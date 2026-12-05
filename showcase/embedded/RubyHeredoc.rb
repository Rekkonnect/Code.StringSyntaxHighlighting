# The heredoc identifier is the target id in upper case, so no comment is needed.
REPORT_SQL = <<~SQL
  SELECT region, COUNT(*) AS orders
  FROM sales
  GROUP BY region
  ORDER BY orders DESC
SQL

# <<-ID allows an indented terminator; the body keeps its indentation.
ARCHIVE_SQL = <<-SQL
  INSERT INTO sales_archive (region, orders)
  SELECT region, orders FROM sales
  SQL

# <<ID requires the terminator at column zero.
COUNT_SQL = <<SQL
SELECT COUNT(*) FROM sales
SQL

# An identifier that does not name a language leaves the binding to the call site,
# so the hint shows sql after the opener.
rows = User.find_by_sql(<<-NOT
  SELECT id, email FROM users
  NOT
)
