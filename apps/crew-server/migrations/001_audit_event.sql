-- The task log: every action by the owner, an agent or the system, from Crew itself
-- and from Paperclip's activity feed. Append-only: rows are never changed or removed,
-- and each row's hash covers the row before it (see src/tasklog/hash.ts).

CREATE TABLE audit_event (
  seq          bigint PRIMARY KEY CHECK (seq > 0),
  at           timestamptz NOT NULL,
  recorded_at  timestamptz NOT NULL DEFAULT now(),
  actor_type   text NOT NULL CHECK (actor_type IN ('owner', 'agent', 'system')),
  actor_id     text,
  agent_id     text,
  run_id       text,
  task_id      text,
  action       text NOT NULL,
  target_type  text,
  target_id    text,
  summary      text NOT NULL DEFAULT '',
  details      jsonb,
  decision     text,
  source       text NOT NULL CHECK (source IN ('crew', 'paperclip')),
  source_id    text,
  prev_hash    text NOT NULL CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  hash         text NOT NULL UNIQUE CHECK (hash ~ '^[0-9a-f]{64}$'),
  search       tsvector GENERATED ALWAYS AS (
                 to_tsvector('simple', action || ' ' || summary || ' ' || coalesce(details::text, ''))
               ) STORED,
  -- Each Paperclip event lands once.
  UNIQUE (source, source_id)
);

CREATE INDEX audit_event_task ON audit_event (task_id, seq);
CREATE INDEX audit_event_agent ON audit_event (agent_id, seq);
CREATE INDEX audit_event_at ON audit_event (at);
CREATE INDEX audit_event_search ON audit_event USING gin (search);

CREATE FUNCTION audit_event_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_event is append-only (% refused)', TG_OP;
END;
$$;

CREATE TRIGGER audit_event_no_update BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION audit_event_append_only();
CREATE TRIGGER audit_event_no_truncate BEFORE TRUNCATE ON audit_event
  FOR EACH STATEMENT EXECUTE FUNCTION audit_event_append_only();

-- Where the worker has read Paperclip's activity feed up to, per company.
-- Written in the same transaction as the events, so a restart resumes exactly.
CREATE TABLE worker_cursor (
  company_id  text PRIMARY KEY,
  last_at     timestamptz NOT NULL,
  last_id     text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
