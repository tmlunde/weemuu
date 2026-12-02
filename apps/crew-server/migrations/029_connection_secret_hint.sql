-- The last 4 characters of a long API key or GitHub token, so the page can say "Ends …x7Qa"
-- and the owner can tell two keys apart. Never for a secret under 16 characters, and never
-- for a server's key (Weemuu made it). Set by the store when the secret is saved or replaced.
ALTER TABLE connection ADD COLUMN secret_hint text CHECK (secret_hint IS NULL OR length(secret_hint) = 4);
