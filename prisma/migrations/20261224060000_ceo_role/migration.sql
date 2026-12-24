BEGIN;

ALTER TABLE "user"
  DROP CONSTRAINT user_role_check,
  ADD CONSTRAINT user_role_check CHECK (role IN ('employee', 'ceo', 'organizer'));

COMMIT;
