-- Plan "Chat with the Tech Lead", step 4: roles come from one table in the code (src/roles.ts),
-- not this CHECK, so Writer and Ops (and later roles) can be hired without a migration each.
-- The database still keeps role ids to plain lower-case words; hiring refuses any role the
-- table doesn't list as hireable.
ALTER TABLE hire DROP CONSTRAINT hire_role_id_check;
ALTER TABLE hire ADD CONSTRAINT hire_role_id_check CHECK (role_id ~ '^[a-z][a-z_]{0,29}$');
