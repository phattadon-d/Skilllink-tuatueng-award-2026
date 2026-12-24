BEGIN;

ALTER TABLE question
  DROP CONSTRAINT question_round_order_check,
  ADD CONSTRAINT question_round_order_check CHECK (round_order > 0);

COMMIT;
