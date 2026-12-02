-- A chat's claude session is resumed only under the system prompt it started with (owner's
-- case, 28 Nov, rc.58): a resumed claude session keeps its first system prompt and ignores a
-- new one, so the Tech Lead never saw his new tools in a chat begun before them. prompt is
-- that prompt's key (chat/reply.ts promptKey); a row without one starts a new session.
ALTER TABLE lead_session ADD COLUMN prompt text;
