-- Kits come back: programs a Weemuu may use in its task runs, installed by
-- Weemuu in user space (<data>/kits, never root) from the pinned sources and locks in kits/kits.ts.
--   kit_install  what Weemuu last did with one kit here: installing (in the background), installed
--                (its size on disk) or failed (why, in plain words). The kit's folder and marker
--                stay the truth for "installed" (kits/install.ts installed); a row says the rest.
--   kit_grant    one Weemuu's own say on one kit, beside its role's default kits (roles.ts
--                profile.kits): given (beyond its role) or taken away (one of its role's). No row:
--                its role decides. item_id: the tool item whose Install gave it (Undo takes it back).
--                Kept apart from tool_grant (097): a kit is no agent tool or MCP server, and a role
--                default can be taken away, which a tool grant can't say.
--   item kind 'tool'  request_tool's ask in Needs you: Install (and give to that Weemuu) or Not now.
-- Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE kit_install (
  kit text PRIMARY KEY CHECK (kit ~ '^[a-z][a-z0-9-]{0,39}$'),
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 60),
  state text NOT NULL CHECK (state IN ('installing', 'installed', 'failed')),
  size_mb integer CHECK (size_mb >= 0),
  error text CHECK (length(error) <= 500),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CONSTRAINT kit_install_failed CHECK ((state = 'failed') = (error IS NOT NULL))
);

CREATE TABLE kit_grant (
  kit text NOT NULL CHECK (kit ~ '^[a-z][a-z0-9-]{0,39}$'),
  agent_id uuid NOT NULL REFERENCES agent (id) ON DELETE CASCADE,
  given boolean NOT NULL,
  item_id uuid REFERENCES item (id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kit, agent_id)
);
CREATE INDEX kit_grant_agent ON kit_grant (agent_id);

ALTER TABLE item DROP CONSTRAINT item_kind;
ALTER TABLE item ADD CONSTRAINT item_kind CHECK (kind IN ('access', 'plan', 'design_pick', 'question', 'comment', 'proposal', 'result_to_review', 'ship', 'lesson', 'stuck', 'hire', 'always_ask', 'change', 'design_plan', 'view', 'tool'));
-- One open ask per Weemuu and kit: asking again joins it.
CREATE UNIQUE INDEX item_one_tool ON item (agent_id, (payload ->> 'kit')) WHERE kind = 'tool' AND state IN ('open', 'undone');

SELECT set_config('search_path', current_setting('crew.home_path'), true);
