-- "This server", for Weemuus too, when the owner allows it (it can be
-- overridden with a clear warning: a small team may start with one server). Same schema
-- rule as 088 (runs/schema.ts).
--   "grant"       on the local server only while its config.agentsMayUse is true (a JSON true, set
--                 only by lean/connections.ts setAgentsMayUse, the owner's switch). Replaces 112's
--                 grant_not_local, which refused every grant on it.
--   connection    when the local server's agentsMayUse stops being true, by any write, every grant
--                 on it goes in the same statement (the service does it too; this is the last wall).
-- The SSH broker still refuses it unless the owner turned it on AND the agent OS user is set up
-- (runs/agent-user.ts): its commands run as that user, never as Weemuu's own.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE OR REPLACE FUNCTION grant_not_local() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM connection WHERE id = NEW.connection_id AND provider = 'local' AND (config -> 'agentsMayUse') IS DISTINCT FROM 'true'::jsonb) THEN
    RAISE EXCEPTION 'no grant on the local server unless the owner lets Weemuus use it' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION local_agents_off() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.provider = 'local' AND (NEW.config -> 'agentsMayUse') IS DISTINCT FROM 'true'::jsonb THEN
    DELETE FROM "grant" WHERE connection_id = NEW.id;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER local_agents_off AFTER UPDATE OF config ON connection FOR EACH ROW EXECUTE FUNCTION local_agents_off();

SELECT set_config('search_path', current_setting('crew.home_path'), true);
