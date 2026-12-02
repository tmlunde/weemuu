-- Telegram (plan "Chat apps", 26 Nov): Weemuu tells the owner when something waits for them, and
-- the owner can approve or send back right there. One bot per company, made by the owner in
-- BotFather; its token is sealed by the vault and no agent ever sees it. The bot belongs to one
-- Telegram account: the one that opened the pairing link. Buttons are signed (HMAC with
-- hmac_sealed's key) and only that account, in its private chat, may press them.
CREATE TABLE telegram_bot (
  company_id      text PRIMARY KEY,
  token_sealed    text NOT NULL,
  hmac_sealed     text NOT NULL,
  bot_username    text NOT NULL CHECK (bot_username ~ '^[A-Za-z0-9_]{3,64}$'),
  owner_user_id   bigint,
  owner_chat_id   bigint,
  owner_name      text,
  pair_code       text CHECK (pair_code ~ '^[A-Za-z0-9]{16,40}$'),
  pair_expires    timestamptz,
  update_offset   bigint NOT NULL DEFAULT 0,
  -- Items raised before this were never sent: connecting doesn't flood the owner with old ones.
  notify_after    timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK ((owner_user_id IS NULL) = (owner_chat_id IS NULL))
);

-- What was sent about which item, so each is sent once and its message can show the outcome.
CREATE TABLE telegram_sent (
  company_id  text NOT NULL,
  item_id     uuid NOT NULL,
  message_id  bigint NOT NULL,
  -- A send-back waiting for the owner's words: the message the bot asked with, to reply to.
  note_message_id bigint,
  sent_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, item_id)
);
