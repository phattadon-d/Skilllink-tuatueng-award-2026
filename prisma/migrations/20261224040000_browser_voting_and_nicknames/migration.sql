BEGIN;

ALTER TABLE "user"
  ADD COLUMN nickname text CHECK (length(nickname) BETWEEN 1 AND 70),
  ADD COLUMN is_candidate boolean NOT NULL DEFAULT true;

CREATE TABLE question_browser (
  browser_id uuid NOT NULL,
  qid integer NOT NULL REFERENCES question,
  time timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (browser_id, qid)
);
CREATE INDEX question_browser_qid_idx ON question_browser (qid);

CREATE FUNCTION cast_browser_vote(browser uuid, round_id integer, selected integer, generation uuid)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(73012, 1);
  IF NOT EXISTS (
    SELECT 1 FROM question q JOIN event e USING (event_id)
    WHERE q.qid = round_id AND q.opening = generation AND e.is_current
  ) THEN
    RETURN 'ROUND_CLOSED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "user" WHERE user_id = selected AND active AND is_candidate) THEN
    RETURN 'INVALID_CANDIDATE';
  END IF;

  INSERT INTO question_browser (browser_id, qid) VALUES (browser, round_id)
  ON CONFLICT (browser_id, qid) DO NOTHING;
  IF NOT FOUND THEN
    RETURN 'ALREADY_VOTED';
  END IF;

  INSERT INTO vote_point (qid, answer) VALUES (round_id, selected);
  RETURN 'ACCEPTED';
END;
$$;
COMMIT;
