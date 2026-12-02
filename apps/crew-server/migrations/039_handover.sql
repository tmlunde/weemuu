-- Hand-over, part 1 (plan "Hand-over: Weemuu pushes approved work, agents never do"): the commit
-- an agent closed its task with, as Weemuu took it in and checked it (hire/handover.ts):
-- { branch, commit, base, files: [{ path, added, removed }], moreFiles, repo }. Part 2 pushes it
-- to a weemuu/ branch once the owner approves the result, and records the pull request here.
ALTER TABLE task_contract ADD COLUMN handover jsonb CHECK (handover IS NULL OR jsonb_typeof(handover) = 'object');
