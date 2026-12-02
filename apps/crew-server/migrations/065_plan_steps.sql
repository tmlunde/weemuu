-- A task's build plan (plan "One fixed process", step 6, S2-tail): up to 8 build steps, then the
-- fixed tail the server adds (Verify, Use, Retro), and later repair steps (2 per stage, step 8)
-- and their new Verify and Use. The 8 still holds for build steps: plans.ts and lead-answers.ts
-- count them; this only makes room for the rest.
ALTER TABLE plan DROP CONSTRAINT plan_steps_check;
ALTER TABLE plan ADD CONSTRAINT plan_steps_check CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) BETWEEN 1 AND 24);
