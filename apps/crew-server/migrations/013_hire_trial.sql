-- The trial's outcome on a hire (plan section 4, "6 Trial"). While a trial runs the hire's
-- stage is 'trial' and trial_result is null; it ends 'passed' or 'failed', at trial_at.
-- Go live (POST /api/hires/<id>/live) needs stage 'trial' and trial_result 'passed'.
ALTER TABLE hire
  ADD COLUMN trial_result text CHECK (trial_result IN ('passed', 'failed')),
  ADD COLUMN trial_at timestamptz;
