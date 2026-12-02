-- "This server": the server Weemuu itself runs on, checked and mapped with the same
-- read-only lines as any server, run here as Weemuu's own OS user instead of over ssh. Same schema
-- rule as 088 (runs/schema.ts).
--   connection    provider 'local': a server row with no secret (no key, nothing in the vault).
--                 Only a local server may have no secret, and there is at most one.
--   "grant"       never on a local server: no agent, role or task may be given this machine
--                 (the SSH broker and lean/connections.ts refuse it too; this is the last wall).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE connection ALTER COLUMN sealed_secret DROP NOT NULL;
ALTER TABLE connection ADD CONSTRAINT connection_local_no_secret CHECK (
  CASE WHEN provider = 'local' THEN kind = 'server' AND sealed_secret IS NULL ELSE sealed_secret IS NOT NULL END
);
CREATE UNIQUE INDEX connection_one_local ON connection (provider) WHERE provider = 'local';

CREATE FUNCTION grant_not_local() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM connection WHERE id = NEW.connection_id AND provider = 'local') THEN
    RAISE EXCEPTION 'no grant on the local server' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER grant_not_local BEFORE INSERT OR UPDATE OF connection_id ON "grant" FOR EACH ROW EXECUTE FUNCTION grant_not_local();

SELECT set_config('search_path', current_setting('crew.home_path'), true);
