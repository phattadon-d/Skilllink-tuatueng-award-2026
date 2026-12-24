BEGIN;
CREATE TABLE IF NOT EXISTS "user" (
  user_id integer PRIMARY KEY CHECK (user_id BETWEEN 1 AND 50),
  first_name text NOT NULL CHECK (length(first_name) BETWEEN 1 AND 70),
  last_name text NOT NULL CHECK (length(last_name) BETWEEN 1 AND 70),
  emp_code text NOT NULL UNIQUE CHECK (length(emp_code) BETWEEN 1 AND 80),
  photo_path text,
  role text NOT NULL CHECK (role IN ('employee', 'organizer'))
);

CREATE TABLE IF NOT EXISTS question (
  qid integer PRIMARY KEY,
  question_name text NOT NULL,
  question_description text NOT NULL,
  round_order integer NOT NULL UNIQUE CHECK (round_order BETWEEN 1 AND 5),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'open', 'closed')),
  opening uuid,
  CHECK ((status = 'open') = (opening IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS one_open_round ON question (status) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS question_user (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES "user",
  qid integer NOT NULL REFERENCES question,
  vote_yet boolean NOT NULL DEFAULT false,
  time timestamptz,
  UNIQUE (user_id, qid),
  CHECK (vote_yet = (time IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS vote_point (
  vote_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  qid integer NOT NULL REFERENCES question,
  answer integer NOT NULL REFERENCES "user"
);

CREATE INDEX IF NOT EXISTS vote_point_qid_answer ON vote_point (qid, answer);

CREATE TABLE IF NOT EXISTS auth_attempt (
  scope text NOT NULL,
  subject text NOT NULL,
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL,
  PRIMARY KEY (scope, subject, window_start)
);

-- Votes share a lock. Round transitions and reset take the same lock exclusively.
CREATE OR REPLACE FUNCTION cast_vote(voter integer, round_id integer, selected integer, generation uuid)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(73012, 1);

  IF NOT EXISTS (SELECT 1 FROM question WHERE qid = round_id AND opening = generation) THEN
    RETURN 'ROUND_CLOSED';
  END IF;
  IF voter = selected OR NOT EXISTS (SELECT 1 FROM "user" WHERE user_id = selected) THEN
    RETURN 'INVALID_CANDIDATE';
  END IF;

  INSERT INTO question_user (user_id, qid, vote_yet, time)
  VALUES (voter, round_id, true, clock_timestamp())
  ON CONFLICT (user_id, qid) DO UPDATE
    SET vote_yet = true, time = clock_timestamp()
    WHERE NOT question_user.vote_yet;
  IF NOT FOUND THEN
    RETURN 'ALREADY_VOTED';
  END IF;

  INSERT INTO vote_point (qid, answer) VALUES (round_id, selected);
  RETURN 'ACCEPTED';
END;
$$;

CREATE OR REPLACE FUNCTION change_round(round_id integer, action text, expected_opening uuid)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  current_status text;
  current_opening uuid;
  ballots jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(73012, 1);
  SELECT status, opening INTO current_status, current_opening FROM question WHERE qid = round_id;
  IF NOT FOUND THEN
    RETURN 'UNKNOWN_ROUND';
  END IF;

  IF action = 'open' THEN
    IF current_status = 'open' THEN
      RETURN 'OK';
    END IF;
    IF EXISTS (SELECT 1 FROM question WHERE status = 'open') THEN
      RETURN 'ANOTHER_ROUND_OPEN';
    END IF;
    UPDATE question SET status = 'open', opening = gen_random_uuid() WHERE qid = round_id;
  ELSIF action = 'close' THEN
    IF current_status <> 'open' OR current_opening IS DISTINCT FROM expected_opening THEN
      RETURN 'ROUND_CLOSED';
    END IF;

    -- Keep only counts before recreating rows. TRUNCATE discards the previous
    -- table storage, including dead tuples. Every replacement has a fresh ID
    -- and shares this close transaction's xmin. Include votes from prior openings.
    SELECT jsonb_agg(to_jsonb(tally)) INTO ballots FROM (
      SELECT qid, answer, count(*)::integer AS votes FROM vote_point GROUP BY qid, answer
    ) AS tally;
    TRUNCATE vote_point;
    INSERT INTO vote_point (qid, answer)
      SELECT tally.qid, tally.answer
      FROM jsonb_to_recordset(COALESCE(ballots, '[]'::jsonb)) AS tally(qid integer, answer integer, votes integer)
      CROSS JOIN LATERAL generate_series(1, tally.votes)
      ORDER BY random();

    UPDATE question SET status = 'closed', opening = NULL WHERE qid = round_id;
  ELSE
    RETURN 'INVALID_ACTION';
  END IF;

  RETURN 'OK';
END;
$$;

INSERT INTO question (qid, round_order, question_name, question_description) VALUES
  (1, 1, 'ผู้ชนะการแต่งกาย', 'เลือกเพื่อนร่วมงานที่คุณเห็นว่าแต่งกายโดดเด่น สะดุดตา และสร้างสีสันให้กับงานมากที่สุดในวันนี้'),
  (2, 2, 'ขวัญใจมหาชน', 'เลือกเพื่อนร่วมงานที่คุณรู้สึกประทับใจ ถูกใจ หรือมีเสน่ห์โดดเด่นในสายตาคุณภายในงานวันนี้'),
  (3, 3, 'นาทีทองแห่งปี', 'เลือกเพื่อนร่วมงานที่คุณเห็นแล้วนึกถึงความเป็นสายมาสาย หรือมีบุคลิกชวนให้นึกถึงรางวัลนี้มากที่สุด'),
  (4, 4, 'พักก่อนค่อยว่ากัน', 'เลือกเพื่อนร่วมงานที่คุณเห็นแล้วนึกถึงคาแรกเตอร์สายพัก สายชิล หรือมีบุคลิกที่เข้ากับรางวัลนี้มากที่สุด'),
  (5, 5, 'ประสานงานชวนลุ้น', 'เลือกเพื่อนร่วมงานที่คุณรู้สึกว่ามีบุคลิกโดดเด่น ชวนลุ้น หรือสร้างสีสันในเรื่องการประสานงานมากที่สุด')
ON CONFLICT (qid) DO UPDATE
SET question_name = EXCLUDED.question_name, question_description = EXCLUDED.question_description;


COMMIT;
