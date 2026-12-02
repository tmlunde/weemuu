-- The access list (plan section 2, access_grant; section 3, "Always ask": Access).
-- A grant is written only when the owner approves an "access" queue item, in the same
-- transaction as the decision. Rows are added or revoked, never edited or removed.
-- Phase 1 resources are GitHub repos only: "github:owner/repo", in lower case.

-- What was asked for. One row per access item, written before the item is raised, so an
-- approved item always finds what it approves. Never changed.
CREATE TABLE access_request (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id       text NOT NULL CHECK (length(agent_id) BETWEEN 1 AND 100),
  resource       text NOT NULL CHECK (resource ~ '^github:[a-z0-9]([a-z0-9-]{0,37}[a-z0-9])?/[a-z0-9._-]{1,100}$'
                                      AND resource !~ '/\.{1,2}$'),
  level          text NOT NULL CHECK (level IN ('read', 'write')),
  -- How long the grant lasts once approved; null means until revoked.
  duration_days  integer CHECK (duration_days BETWEEN 1 AND 365),
  requested_by   text NOT NULL CHECK (requested_by IN ('owner', 'agent')),
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE access_grant (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id       text NOT NULL,
  resource       text NOT NULL,
  level          text NOT NULL CHECK (level IN ('read', 'write')),
  granted_by     text NOT NULL,
  granted_at     timestamptz NOT NULL,
  expires_at     timestamptz CHECK (expires_at > granted_at),
  revoked_by     text,
  revoked_at     timestamptz,
  -- The approved access item. One grant per item, so a replayed decision can't grant twice.
  inbox_item_id  uuid NOT NULL UNIQUE REFERENCES inbox_item (id),
  request_id     uuid NOT NULL UNIQUE REFERENCES access_request (id),
  CHECK ((revoked_by IS NULL) = (revoked_at IS NULL))
);

CREATE INDEX access_grant_agent ON access_grant (agent_id, resource);

CREATE FUNCTION access_list_insert_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is insert-only (% refused)', TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE TRIGGER access_request_no_update BEFORE UPDATE OR DELETE ON access_request
  FOR EACH ROW EXECUTE FUNCTION access_list_insert_only();
CREATE TRIGGER access_request_no_truncate BEFORE TRUNCATE ON access_request
  FOR EACH STATEMENT EXECUTE FUNCTION access_list_insert_only();

-- The one change a grant may take: being revoked, once. Everything else stays as written.
CREATE FUNCTION access_grant_revoke_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL AND NEW.revoked_by IS NOT NULL
     AND (NEW.id, NEW.agent_id, NEW.resource, NEW.level, NEW.granted_by, NEW.granted_at,
          NEW.expires_at, NEW.inbox_item_id, NEW.request_id)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.agent_id, OLD.resource, OLD.level, OLD.granted_by, OLD.granted_at,
          OLD.expires_at, OLD.inbox_item_id, OLD.request_id)
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'access_grant rows are added or revoked, never edited (% refused)', TG_OP;
END;
$$;

-- A new grant must match its request exactly and point at an approved access item for the
-- same agent. Grants are written in the transaction that approves the item, so this holds
-- at insert time; anything else (a hand-written grant, a widened level) is refused here too.
CREATE FUNCTION access_grant_check_approved() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM inbox_item i JOIN access_request r ON r.id = NEW.request_id
    WHERE i.id = NEW.inbox_item_id
      AND i.kind = 'access' AND i.status = 'approved'
      AND i.source_id = 'access_request:' || r.id::text
      AND i.agent_id = NEW.agent_id AND r.agent_id = NEW.agent_id
      AND r.resource = NEW.resource AND r.level = NEW.level
      AND NEW.revoked_at IS NULL
      AND NEW.expires_at IS NOT DISTINCT FROM NEW.granted_at + make_interval(hours => r.duration_days * 24)
  ) THEN
    RAISE EXCEPTION 'access_grant needs an approved access item that asked for exactly this grant';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER access_grant_approved_only BEFORE INSERT ON access_grant
  FOR EACH ROW EXECUTE FUNCTION access_grant_check_approved();

CREATE TRIGGER access_grant_append_only BEFORE UPDATE OR DELETE ON access_grant
  FOR EACH ROW EXECUTE FUNCTION access_grant_revoke_only();
CREATE TRIGGER access_grant_no_truncate BEFORE TRUNCATE ON access_grant
  FOR EACH STATEMENT EXECUTE FUNCTION access_list_insert_only();
