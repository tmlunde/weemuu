-- Company, simple (docs/plans/company.md; lean/company-numbers.ts): the owner's settings the
-- numbers need. Same schema rule as 088 (runs/schema.ts).
--   owner.hours_start, hours_end  the owner's working hours, Monday to Friday (8 to 17): an ask
--                                 answered outside them counts as after hours
--   owner.time_zone               an IANA zone ("Europe/Oslo"); null: the server's own
--   owner.week_telegram           Your week on Telegram, Monday 08:00 the owner's time (on)
--   owner.week_sent_on            the Monday it was last sent, so it goes once a week
--   owner.company_dismissed       the noticed card the owner closed ("sent_back:2026-11-30")
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE owner
  ADD COLUMN hours_start smallint NOT NULL DEFAULT 8 CHECK (hours_start BETWEEN 0 AND 23),
  ADD COLUMN hours_end smallint NOT NULL DEFAULT 17 CHECK (hours_end BETWEEN 1 AND 24),
  ADD COLUMN time_zone text CHECK (length(time_zone) BETWEEN 1 AND 64),
  ADD COLUMN week_telegram boolean NOT NULL DEFAULT true,
  ADD COLUMN week_sent_on date,
  ADD COLUMN company_dismissed text CHECK (length(company_dismissed) <= 64),
  ADD CONSTRAINT owner_hours CHECK (hours_start < hours_end);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
