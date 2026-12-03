-- The coffee chat as a kind of chat (docs/plans/coffee.md C3, re-planned with ):
-- the same chat, chat_member and message rows as every thread, with
--   chat.kind         'work' (every thread so far) or 'coffee' (small talk: Haiku, short, turns)
--   chat.kept         the owner kept it; an unkept coffee thread is hidden after its day and
--                     deleted after 7 (lean/chats.ts sweepCoffee)
--   chat.rested_at    after four exchanges it rests: no second voice, no faces, a quiet note
--   chat.second_used  a second Weemuu chimed in (or passed): once a chat
--   message kinds     'reaction' (a face as a turn: happy, surprised or nod, no run) and 'pass'
--                     (a Weemuu let the moment go: "Nuvi passes, and sips")
-- agent_note: what a Weemuu keeps about the owner from a coffee chat: one line ≤ 200 characters,
-- tagged with a project or none, ≤ 20 per Weemuu (lean/notes.ts); used_at: the last run that read
-- it; unused for a month, it fades. The owner sees and forgets each one (What a Weemuu always knows).
-- coffee_day gains the slot 'starter': the morning's one conversation starter (lean/coffee.ts).
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE chat ADD COLUMN kind text NOT NULL DEFAULT 'work' CHECK (kind IN ('work', 'coffee'));
ALTER TABLE chat ADD COLUMN kept boolean NOT NULL DEFAULT false;
ALTER TABLE chat ADD COLUMN rested_at timestamptz;
ALTER TABLE chat ADD COLUMN second_used boolean NOT NULL DEFAULT false;
-- A coffee thread never belongs to a task, so no work run's context reads it.
ALTER TABLE chat ADD CONSTRAINT chat_coffee_no_task CHECK (kind <> 'coffee' OR (task_ref IS NULL AND parent_chat_id IS NULL));
CREATE INDEX chat_coffee ON chat (created_at) WHERE kind = 'coffee';

ALTER TABLE message DROP CONSTRAINT message_kind_check;
ALTER TABLE message ADD CONSTRAINT message_kind_check CHECK (kind IN ('text', 'ask', 'stop', 'note', 'board', 'reaction', 'pass'));
ALTER TABLE message ADD CONSTRAINT message_reaction CHECK (kind <> 'reaction' OR (author = 'agent' AND body IN ('happy', 'surprised', 'nod')));
ALTER TABLE message ADD CONSTRAINT message_pass CHECK (kind <> 'pass' OR author = 'agent');

CREATE TABLE agent_note (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES agent (id) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 200),
  project_id uuid REFERENCES project (id) ON DELETE SET NULL,
  chat_id uuid REFERENCES chat (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);
CREATE INDEX agent_note_agent ON agent_note (agent_id, created_at DESC);

ALTER TABLE coffee_day DROP CONSTRAINT coffee_day_slot_check;
ALTER TABLE coffee_day ADD CONSTRAINT coffee_day_slot_check CHECK (slot IN ('morning', 'afternoon', 'light', 'starter'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
