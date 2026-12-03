-- Boards (docs/plans/boards.md): what a Weemuu makes, seen where it's talked about. One board has an
-- ID in its project's own numbers, shared with tasks (HAR-7: n is one past the highest task or board
-- number, lean/work.ts nextNumber), the thread it came from, its maker and its versions. Files live
-- on disk under <data>/boards/<board id>/v<n>/, written by crew-server, never by an agent.
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE board (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE CHECK (ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}$'),
  project_id uuid NOT NULL REFERENCES project (id) ON DELETE CASCADE,
  n integer NOT NULL CHECK (n > 0),
  kind text NOT NULL CHECK (kind IN ('library', 'prototype', 'images', 'pdf', 'file')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  about text CHECK (length(about) <= 2000),
  chat_id uuid REFERENCES chat (id) ON DELETE SET NULL,
  agent_id uuid REFERENCES agent (id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  asks jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(asks) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, n)
);
CREATE INDEX board_project ON board (project_id, created_at DESC);

CREATE TABLE board_version (
  board_id uuid NOT NULL REFERENCES board (id) ON DELETE CASCADE,
  v integer NOT NULL CHECK (v > 0),
  note text CHECK (length(note) <= 1000),
  frames jsonb CHECK (frames IS NULL OR jsonb_typeof(frames) = 'object'),
  flow jsonb CHECK (flow IS NULL OR jsonb_typeof(flow) = 'object'),
  files jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(files) = 'array'),
  run_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, v)
);

CREATE TABLE board_answer (
  board_id uuid NOT NULL REFERENCES board (id) ON DELETE CASCADE,
  ask_id text NOT NULL CHECK (length(ask_id) BETWEEN 1 AND 40),
  answer text NOT NULL CHECK (length(answer) BETWEEN 1 AND 200),
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, ask_id)
);

-- A message of kind 'board' in a thread is the board's card.
ALTER TABLE message ADD COLUMN board_id uuid REFERENCES board (id) ON DELETE SET NULL;
ALTER TABLE message DROP CONSTRAINT message_kind_check;
ALTER TABLE message ADD CONSTRAINT message_kind_check CHECK (kind IN ('text', 'ask', 'stop', 'note', 'board'));
ALTER TABLE message ADD CONSTRAINT message_board CHECK (kind <> 'board' OR board_id IS NOT NULL);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
