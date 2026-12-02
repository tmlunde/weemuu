-- A picture the owner pasted on a view item's card (plan "One window": designs show what they
-- look like, also when they are links Weemuu can't see, such as a claude.ai artifact). A preview
-- only, not a record: one per item, small (the browser shrinks it to a card-sized image under
-- 60 KB, below the site's 64 KB request limit), replaced by the next paste, and gone when the
-- item is retired or deleted. No history is kept.
CREATE TABLE view_item_picture (
  item_id     uuid PRIMARY KEY REFERENCES view_item (id) ON DELETE CASCADE,
  company_id  text NOT NULL,
  type        text NOT NULL CHECK (type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  bytes       bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 61440),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION view_item_picture_drop_retired() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM view_item_picture WHERE item_id = NEW.id;
  RETURN NEW;
END $$;

CREATE TRIGGER view_item_picture_retired AFTER UPDATE OF state ON view_item
  FOR EACH ROW WHEN (NEW.state = 'retired' AND OLD.state <> 'retired')
  EXECUTE FUNCTION view_item_picture_drop_retired();
