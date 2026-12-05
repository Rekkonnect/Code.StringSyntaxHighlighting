# Query strings passed to the ActiveRecord APIs this extension recognises.
class Report < ApplicationRecord
  def self.recent
    find_by_sql("SELECT * FROM reports ORDER BY created_at DESC LIMIT 20")
  end

  def self.total
    count_by_sql("SELECT COUNT(*) FROM reports")
  end

  def self.archive!(connection)
    connection.execute("DELETE FROM reports WHERE archived_at IS NOT NULL")
  end
end
