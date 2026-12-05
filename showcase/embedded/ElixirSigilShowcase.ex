defmodule StringSyntax.ElixirSigilShowcase do
  # A sigil whose name is SQL (case-insensitive) denotes the SQL target. The
  # uppercase ~SQL does not interpolate or decode escapes, so the heredoc body is
  # kept exactly as written.

  REPORT_SQL = ~SQL"""
  SELECT region, COUNT(*) AS orders
  FROM sales
  GROUP BY region
  ORDER BY orders DESC
  """

  # The lowercase ~sql sigil interpolates, so a #{} hole is a parameter rather
  # than SQL text.
  REGION_SQL = ~sql(SELECT * FROM regions WHERE name = #{region})
end
