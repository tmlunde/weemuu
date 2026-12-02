-- The watchdog's start point: the time of its first check. Breaks that happened before it
-- are history (from before Crew was watching) and are left alone, not raised.
-- A watchdog that has already handled rows keeps raising everything after its cursor.
ALTER TABLE watchdog_cursor ADD COLUMN started_at timestamptz;
UPDATE watchdog_cursor SET started_at = 'epoch' WHERE last_seq > 0;
