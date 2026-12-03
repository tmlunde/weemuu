-- A board is named under the task it was made for: a board made in a task's thread is EAR-1-B1 (a
-- part's, EAR-1.2-B1), shown as "EAR-1 · design v1", not a number of its own (EAR-2). label holds the
-- words before the version ("EAR-1 · design", a second board at the same step "EAR-1 · design 2");
-- a board outside a task keeps the project's number and no label. n stays for boards renamed here, so
-- their old number is never given to a task, and is null for new boards under a task.
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE board ALTER COLUMN n DROP NOT NULL;
ALTER TABLE board ADD COLUMN task_id uuid REFERENCES task (id) ON DELETE SET NULL;
ALTER TABLE board ADD COLUMN label text CHECK (length(label) BETWEEN 1 AND 60);
ALTER TABLE board DROP CONSTRAINT board_ref_check;
ALTER TABLE board ADD CONSTRAINT board_ref_check CHECK (ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}((\.[0-9]{1,2})?-B[0-9]{1,2})?$');
ALTER TABLE board ADD CONSTRAINT board_named CHECK (n IS NOT NULL OR ref ~ '-B[0-9]{1,2}$');
CREATE INDEX board_task ON board (task_id, created_at) WHERE task_id IS NOT NULL;

-- Boards already made in a task's thread take their task's name; their card line says so too.
WITH t AS (
  SELECT b.id, b.ref AS old, t.id AS task_id, t.ref || '-B' || row_number() OVER (PARTITION BY t.id ORDER BY b.created_at, b.id) AS ref,
         t.ref || ' · ' || coalesce(t.step, 'design') ||
           CASE WHEN row_number() OVER (PARTITION BY t.id, t.step ORDER BY b.created_at, b.id) > 1
                THEN ' ' || row_number() OVER (PARTITION BY t.id, t.step ORDER BY b.created_at, b.id) ELSE '' END AS label
    FROM board b JOIN task t ON t.chat_id = b.chat_id
), moved AS (
  UPDATE board b SET ref = t.ref, task_id = t.task_id, label = t.label FROM t WHERE b.id = t.id RETURNING b.id, t.old, b.ref
)
UPDATE message m SET body = moved.ref || substr(m.body, length(moved.old) + 1)
  FROM moved WHERE m.board_id = moved.id AND m.kind = 'board' AND starts_with(m.body, moved.old || ' ');

SELECT set_config('search_path', current_setting('crew.home_path'), true);
