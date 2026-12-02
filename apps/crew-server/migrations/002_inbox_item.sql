-- The "waiting for you" queue. Each item is mirrored to a Paperclip
-- request_board_approval (paperclip_approval_id), so a decision made in Crew
-- shows in Paperclip and one made in Paperclip shows in Crew.

CREATE TABLE inbox_item (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind                   text NOT NULL CHECK (kind IN
                           ('proposal', 'result_to_review', 'access', 'always_ask', 'stuck', 'budget_warning', 'hire')),
  agent_id               text,
  task_id                text,
  paperclip_approval_id  text UNIQUE,
  title                  text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  why                    text NOT NULL CHECK (length(why) BETWEEN 1 AND 2000),
  status                 text NOT NULL DEFAULT 'waiting'
                           CHECK (status IN ('waiting', 'approved', 'sent_back', 'dropped')),
  decided_by             text,
  decided_at             timestamptz,
  note                   text,
  -- Dedup key from whoever raised the item; raising the same key again returns the first item.
  source_id              text UNIQUE,
  created_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'waiting') = (decided_at IS NULL)),
  CHECK (status <> 'sent_back' OR length(note) > 0)
);

CREATE INDEX inbox_item_waiting ON inbox_item (created_at) WHERE status = 'waiting';
