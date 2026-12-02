-- Guests in chat and in the owner's notes (plan "@ mentions", steps 7 and 7b; mentions choices
-- 24 to 32, and M47). A guest's answer is an agent row in the host's thread with `speaker` set
-- (080); these columns carry what the buttons under it need, decided by Weemuu, never read from
-- the answer's text:
--   chat_message.offer      a guest answer that offered "Ask Duuni to make it a task" (in chat),
--                           or "Make it a step for Formi" (a note's look)
--   chat_message.ask        an owner row the owner sent with that button: an ask to the host,
--                           with the guest answer it came from (ask_from)
--   inbox_item.note_looks   the guest looks an owner's note started, at most 2, each
--                           {agentId, name, role, state: pending|done|failed, text?, why?, messageId?}:
--                           the give-back waits for them (at most 2 minutes, flow.ts) and then
--                           carries their words to the task's agent, as data
ALTER TABLE chat_message
  ADD COLUMN offer text CHECK (offer IN ('ask_host', 'make_step')),
  ADD COLUMN ask text CHECK (ask IN ('guest')),
  ADD COLUMN ask_from uuid REFERENCES chat_message (id);
ALTER TABLE chat_message ADD CONSTRAINT chat_message_offer_guest CHECK (offer IS NULL OR speaker IS NOT NULL OR sender = 'weemuu');
ALTER TABLE chat_message ADD CONSTRAINT chat_message_ask_owner CHECK ((ask IS NULL) = (ask_from IS NULL) AND (ask IS NULL OR sender = 'owner'));

ALTER TABLE inbox_item
  ADD COLUMN note_looks jsonb CHECK (note_looks IS NULL OR (jsonb_typeof(note_looks) = 'array' AND jsonb_array_length(note_looks) <= 2));

-- Weemuu's own lines about a note's look (the owner's note, "Formi couldn't look now") carry the
-- note's item too, so the record they belong to shows them.
ALTER TABLE chat_message DROP CONSTRAINT chat_message_check;
ALTER TABLE chat_message ADD CONSTRAINT chat_message_check CHECK (inbox_item IS NULL OR sender IN ('agent', 'weemuu'));
