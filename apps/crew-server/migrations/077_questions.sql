-- Answer a Weemuu's question in one place (plan "Questions", 28 Nov):
--   inbox_item.ask     the structured question an agent asked (ask_owner): question, why, the
--                      options with their fixed actions (connect_read, go_without, answer_text),
--                      and what it touches. Null for every other item and for older questions.
--   inbox_item.answer  how the owner answered it in Weemuu: the option or their own words, what
--                      the answer did (a read yes it gave), and when. Undo clears it.
ALTER TABLE inbox_item ADD COLUMN ask jsonb CHECK (ask IS NULL OR jsonb_typeof(ask) = 'object');
ALTER TABLE inbox_item ADD COLUMN answer jsonb CHECK (answer IS NULL OR jsonb_typeof(answer) = 'object');
