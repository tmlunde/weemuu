-- Weemuu without Paperclip, step 0 (lean spec §2): the first lean tables, in a schema of their
-- own beside today's tables, so the old pages keep running while each part moves over; the
-- cut-over drops the old ones. No company_id: one install is one team. owner_session,
-- setup_code and handoff_token stay where they are and are used as they are.
--   owner     the one owner: who they are, the address, goals and the onboarding steps done
--   agent     a Weemuu: role, name, personality, values, skills, its mode (how freely it works,
--             mapped to claude's --permission-mode), model, face, hand, cap, stage, pause.
--             Two of one role are allowed (no one-per-role index)
--   run       one claude -p process (runs/runner.ts): what for, how it ended, its cost, and the
--             sha256 of its per-run token, cleared at exit. One open task run per agent
--   run_log   the run's stdout, chunk by chunk, in the shape now/steps.ts reads (seq, at, stream, chunk)
--
-- The schema is "lean" on a real install (search_path public). The tests migrate into a schema
-- of their own (db/testdb.ts), so theirs is "<that schema>_lean": runs/schema.ts has the same rule.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
DO $$ BEGIN EXECUTE format('CREATE SCHEMA %I', current_setting('crew.lean')); END $$;
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE owner (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  name text CHECK (length(name) BETWEEN 1 AND 200),
  role text CHECK (length(role) BETWEEN 1 AND 200),
  password_hash text,
  public_url text CHECK (length(public_url) BETWEEN 1 AND 500),
  goals jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(goals) = 'array'),
  onboarding jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(onboarding) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE agent (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (length(role) BETWEEN 1 AND 100),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  personality text NOT NULL DEFAULT '',
  "values" text NOT NULL DEFAULT '',
  skills text[] NOT NULL DEFAULT '{}',
  mode text NOT NULL DEFAULT 'manual' CHECK (mode IN ('plan', 'design', 'manual', 'accept_edits', 'auto')),
  model text CHECK (length(model) BETWEEN 1 AND 100),
  face jsonb,
  hand jsonb,
  monthly_cap_usd numeric(10, 2) CHECK (monthly_cap_usd >= 0),
  stage text NOT NULL DEFAULT 'hired' CHECK (stage IN ('hired', 'trial', 'live', 'gone')),
  paused_by text CHECK (length(paused_by) BETWEEN 1 AND 100),
  paused_reason text CHECK (length(paused_reason) <= 2000),
  paused_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  CONSTRAINT agent_paused_who CHECK ((paused_at IS NULL) = (paused_by IS NULL)),
  CONSTRAINT agent_left CHECK ((stage = 'gone') = (left_at IS NOT NULL))
);

CREATE TABLE run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES agent (id),
  kind text NOT NULL CHECK (kind IN ('task', 'chat', 'trial', 'describe', 'map', 'lead_answer', 'ask_agent')),
  -- The task, step and chat tables come with their parts; foreign keys then.
  task_id uuid,
  step_id uuid,
  chat_id uuid,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed', 'stopped', 'lost')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  exit_reason text CHECK (length(exit_reason) <= 500),
  cost_usd numeric(12, 6) CHECK (cost_usd >= 0),
  -- False when the run left no result (killed, lost): budgets count it at the agent's average.
  cost_known boolean NOT NULL DEFAULT false,
  tokens_in bigint CHECK (tokens_in >= 0),
  tokens_out bigint CHECK (tokens_out >= 0),
  duration_ms integer CHECK (duration_ms >= 0),
  model text,
  session_id text,
  cwd text,
  pid integer,
  -- sha256 of the run's token for Weemuu's agent tools; set only while the run is open.
  token_hash text CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT run_open CHECK ((status = 'running') = (ended_at IS NULL)),
  CONSTRAINT run_token_open CHECK (token_hash IS NULL OR status = 'running')
);
CREATE UNIQUE INDEX run_one_open_task ON run (agent_id) WHERE kind = 'task' AND status = 'running';
CREATE UNIQUE INDEX run_token ON run (token_hash) WHERE token_hash IS NOT NULL;
CREATE INDEX run_agent_started ON run (agent_id, started_at);
CREATE INDEX run_open_runs ON run (status) WHERE status = 'running';

CREATE TABLE run_log (
  run_id uuid NOT NULL REFERENCES run (id) ON DELETE CASCADE,
  seq integer NOT NULL CHECK (seq >= 0),
  at timestamptz NOT NULL DEFAULT now(),
  stream text NOT NULL CHECK (stream IN ('stdout', 'stderr', 'system')),
  chunk text NOT NULL,
  PRIMARY KEY (run_id, seq)
);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
