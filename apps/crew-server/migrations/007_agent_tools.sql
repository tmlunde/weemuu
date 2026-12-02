-- Crew's agent tools (plan section 3, "Every task has a done when"):
-- propose_task records who proposed a contract; close_task stores the proof and the
-- closing report when the agent hands a finished task to the owner for review.
-- Each done_when line may now carry the agent's evidence: {text, ticked, evidence}.
ALTER TABLE task_contract
  ADD COLUMN proposed_by    text,
  ADD COLUMN proof          text,
  ADD COLUMN closing_report jsonb,
  ADD COLUMN submitted_at   timestamptz;
