defmodule StringSyntax.ElixirCallSites do
  # Ecto passes the repo first, so the SQL is argument 1 of these entry points.
  def report(repo) do
    Ecto.Adapters.SQL.query(repo, "SELECT * FROM reports ORDER BY created_at DESC LIMIT 20")
  end

  def report!(repo) do
    Ecto.Adapters.SQL.query!(repo, "SELECT COUNT(*) FROM reports")
  end

  def stream(repo) do
    Ecto.Adapters.SQL.stream(repo, "SELECT id FROM reports")
  end

  def report_many(repo) do
    Ecto.Adapters.SQL.query_many(repo, "SELECT id, name FROM reports")
  end

  # Repo.query takes the SQL first (argument 0), gated by a receiver name ending
  # in Repo.
  def total(repo) do
    MyApp.Repo.query("SELECT COUNT(*) FROM reports")
  end

  def archive(repo) do
    MyApp.Repo.query("DELETE FROM reports WHERE archived_at IS NOT NULL")
  end
end
