import { withDatabase } from "./database.mjs";

if (process.argv[2] !== "--confirm-rehearsal-reset") {
  throw new Error("Usage: npm run db:reset -- --confirm-rehearsal-reset");
}

await withDatabase(async (client) => {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(73012, 1)");
    const { rowCount } = await client.query("SELECT 1 FROM question WHERE status = 'open'");
    if (rowCount) throw new Error("Close the current round before clearing rehearsal votes");
    await client.query(`
      DELETE FROM vote_point v USING question q, event e
      WHERE v.qid = q.qid AND q.event_id = e.event_id AND e.is_current;
      DELETE FROM question_user qu USING question q, event e
      WHERE qu.qid = q.qid AND q.event_id = e.event_id AND e.is_current;
      DELETE FROM question_browser qb USING question q, event e
      WHERE qb.qid = q.qid AND q.event_id = e.event_id AND e.is_current;
      UPDATE question q SET status = 'waiting', opening = NULL
      FROM event e WHERE q.event_id = e.event_id AND e.is_current;
    `);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
});
console.log("Rehearsal votes cleared for the current event. Its rounds are waiting.");
