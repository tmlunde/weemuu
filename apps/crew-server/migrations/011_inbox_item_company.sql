-- Each queue item belongs to one Paperclip company. Before this, every company's items
-- shared one list, so breaks in other companies on the same Paperclip (the live tests'
-- companies, later the trial company) showed in the owner's "Waiting for you".
-- Old rows start as NULL; Queue.backfillCompany() fills those it can from the linked
-- Paperclip approval's company. Rows it can't place stay NULL and are in no queue.
ALTER TABLE inbox_item ADD COLUMN company_id text;
CREATE INDEX inbox_item_company ON inbox_item (company_id, created_at);
