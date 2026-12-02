-- Pictures on a Mac (plan "One fixed process", step 10; S9, the owner's yes at merge): the
-- project's test stack address, set by the owner only. On a Mac, Weemuu itself takes Verify's and
-- Use's pictures of this address, and visits no other origin (look/stack-shots.ts).
ALTER TABLE project ADD COLUMN test_stack_url text CHECK (length(test_stack_url) BETWEEN 8 AND 300 AND test_stack_url ~ '^https?://[^/@\s]+(/[^\s]*)?$');
