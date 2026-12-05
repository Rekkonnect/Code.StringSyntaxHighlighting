defmodule StringSyntax.ElixirDirectiveShowcase do
  # Queries kept next to the code that runs them. The directive comment on the
  # line above each literal names its language, and the literal keeps its raw
  # body: the heredoc's indentation is not stripped.

  # language=sql
  REPORT_QUERY = """
  SELECT region, COUNT(*) AS orders
  FROM sales
  WHERE created_at >= :since
  GROUP BY region
  ORDER BY orders DESC
  """

  # language=sql
  REGION_UPSERT = "INSERT INTO regions (name) VALUES (:name) ON CONFLICT (name) DO NOTHING"
end
