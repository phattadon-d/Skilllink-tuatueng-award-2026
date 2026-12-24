BEGIN;

SELECT pg_advisory_xact_lock(73012, 1);

DELETE FROM question q
USING event e
WHERE q.event_id = e.event_id
  AND e.event_name = 'skilllink tuatueng award 2026'
  AND q.status = 'waiting'
  AND (q.round_order, q.question_name) IN (
    (3, 'นาทีทองแห่งปี'),
    (4, 'พักก่อนค่อยว่ากัน'),
    (5, 'ประสานงานชวนลุ้น')
  )
  AND NOT EXISTS (SELECT 1 FROM vote_point v WHERE v.qid = q.qid)
  AND NOT EXISTS (SELECT 1 FROM question_user u WHERE u.qid = q.qid)
  AND NOT EXISTS (SELECT 1 FROM question_browser b WHERE b.qid = q.qid);

COMMIT;
