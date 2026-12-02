-- 073 added plan.ship_commit with no value for rows already there. A Ship card raised before it
-- (kind plan, source plan_done:<plan>, plan_done:<plan>:r<n> or plan_done:<plan>:you) waits with
-- ship_commit empty, so its yes would be refused as stale. The commit that card named is the one
-- Verify checked then, plan.verify_commit: set it, only for plans whose Ship card still waits.
UPDATE plan p
   SET ship_commit = p.verify_commit
 WHERE p.ship_commit IS NULL
   AND p.verify_commit IS NOT NULL
   AND EXISTS (
     SELECT 1 FROM inbox_item i
      WHERE i.status = 'waiting'
        AND (i.source_id = 'plan_done:' || p.id::text OR i.source_id LIKE 'plan_done:' || p.id::text || ':%')
   );
