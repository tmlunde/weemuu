-- The commit a Ship card names (security read M-3): set once, when the Ship round is raised,
-- from the commit Verify checked (plan.verify_commit). The yes ships this one and no other: it is
-- refused when verify_commit has moved since, and a later build step means a new Ship round.
ALTER TABLE plan ADD COLUMN ship_commit text;
