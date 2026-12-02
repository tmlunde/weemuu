-- Project members. Same schema rule as 088 (runs/schema.ts).
-- 104–109 are left free on purpose: Part 9 (removing Paperclip) is built on another branch at the
-- same time and may take them; tests/recipes.test.ts allows exactly that gap.
--   project_person  the people (lean.member) on a project, put there by the owner or an admin.
--                   A member or admin sees the project, its tasks on Work, and the threads of the
--                   project and of its tasks (lean/who-may.ts projectWhere, threadWhere).
--                   (project_member is the Weemuus on a project; this is the people.)
--   chat_seen       each person's own marker on a thread: when they last read it (unread) and
--                   their own pin. The owner's stay chat.seen_at and chat.pinned.
--   message.member_id  who wrote a person's line: author 'member' with the member's id. The
--                   owner's lines stay author 'owner' (old rows too).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE project_person (
  project_id uuid NOT NULL REFERENCES project (id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES member (id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  added_by uuid REFERENCES member (id),
  PRIMARY KEY (project_id, member_id)
);
CREATE INDEX project_person_member ON project_person (member_id);

CREATE TABLE chat_seen (
  chat_id uuid NOT NULL REFERENCES chat (id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES member (id) ON DELETE CASCADE,
  seen_at timestamptz,
  pinned boolean NOT NULL DEFAULT false,
  PRIMARY KEY (chat_id, member_id)
);
CREATE INDEX chat_seen_member ON chat_seen (member_id);

ALTER TABLE message ADD COLUMN member_id uuid REFERENCES member (id);
ALTER TABLE message DROP CONSTRAINT message_author_check;
ALTER TABLE message ADD CONSTRAINT message_author_check CHECK (author IN ('owner', 'member', 'agent', 'weemuu'));
ALTER TABLE message ADD CONSTRAINT message_member CHECK ((author = 'member') = (member_id IS NOT NULL));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
