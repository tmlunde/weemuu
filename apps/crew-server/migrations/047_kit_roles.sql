-- Tools page (plan "Tools page", T1): who may use each tool kit. A kit without a row uses its
-- default (the roles whose profile lists it, roles.ts); once the owner changes it on the Tools
-- page, the row holds exactly the roles that may. Each change is logged (kit.roles_changed).
CREATE TABLE kit_roles (
  company_id  text NOT NULL,
  kit         text NOT NULL CHECK (kit ~ '^[a-z][a-z0-9-]{0,39}$'),
  roles       text[] NOT NULL CHECK (cardinality(roles) <= 30),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, kit)
);
