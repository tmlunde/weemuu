-- The audit log grows fast (Paperclip's own events are copied in; one loop wrote 800,000 on
-- 22–23 Nov), and a project's status line looked it up by action and time and by target with
-- no index for either, so each status scanned the whole log. These two make them lookups.
CREATE INDEX audit_event_action_at ON audit_event (action, at);
CREATE INDEX audit_event_target ON audit_event (target_type, target_id);
