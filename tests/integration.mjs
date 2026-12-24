import "dotenv/config";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import pg from "pg";
import sharp from "sharp";

const target = new URL(process.env.TEST_DATABASE_URL ?? "postgresql://localhost/missing");
assert.ok(["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname === "/new_year_test",
  "Use an isolated localhost PostgreSQL database named new_year_test");
const origin = new URL(process.env.TEST_APP_URL ?? "http://127.0.0.1:3005");
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname));
const password = process.env.ORGANIZER_PASSWORD;
const db = new pg.Client({ connectionString: target.href });
const n = 50;
const employees = Array.from({ length: n }, (_, index) => index + 1);

function session() {
  const cookies = new Map();
  return async (path, { method = "GET", body, type = "application/json" } = {}) => {
    const headers = { Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join("; ") };
    if (method !== "GET") Object.assign(headers, { "X-Awards-Request": "1", "Content-Type": type });
    const response = await fetch(new URL(`/api/${path}`, origin), {
      method, headers, body: type === "application/json" && body !== undefined ? JSON.stringify(body) : body,
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const separator = pair.indexOf("=");
      cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
  };
}
const post = (api, path, body = {}) => api(path, { method: "POST", body });

async function login(id) {
  const api = session();
  const identity = await post(api, "auth/identify", { empCode: `REHEARSAL-${id}` });
  assert.equal(identity.status, 201, JSON.stringify(identity.body));
  assert.equal(identity.body.id, id);
  assert.equal((await api("roster")).status, 401);
  assert.equal((await post(api, "auth/confirm", { personId: id })).status, 201);
  return api;
}

async function round(api, id) {
  const state = await api("state");
  assert.equal(state.status, 200, JSON.stringify(state.body));
  assert.equal(state.cache, "private, no-store");
  return state.body.rounds.find((entry) => entry.id === id);
}

async function inspectClosed(id, browser = false) {
  const { rows: votes } = await db.query(`
    SELECT vote_id, answer, xmin::text, ctid::text
    FROM vote_point WHERE qid = $1 ORDER BY ctid
  `, [id]);
  const { rows: attendance } = await db.query(browser ?
    "SELECT browser_id, time, xmin::text FROM question_browser WHERE qid = $1 ORDER BY time, browser_id" :
    "SELECT user_id, time, xmin::text FROM question_user WHERE qid = $1 ORDER BY time, id", [id]);
  assert.equal(votes.length, 50);
  assert.equal(attendance.length, 50);
  assert.ok(attendance.every((item) => item.time));
  assert.equal(new Set(votes.map((vote) => vote.xmin)).size, 1);
  const ballotTransaction = votes[0].xmin;
  assert.ok(attendance.every((item) => item.xmin !== ballotTransaction));
  assert.equal(new Set(votes.map((vote) => vote.vote_id)).size, 50);
  return { votes, attendance };
}

test("two-round voting API, privacy rewrite, and Docker PostgreSQL 18", async (t) => {
  await db.connect();
  t.after(() => db.end());
  const { rows: [version] } = await db.query("SHOW server_version_num");
  assert.match(version.server_version_num, /^18/);
  const { rowCount } = await db.query(`SELECT 1 FROM "user" WHERE emp_code NOT LIKE 'REHEARSAL-%'`);
  assert.equal(rowCount, 0);
  await db.query("TRUNCATE vote_point, question_user, question_browser, auth_attempt RESTART IDENTITY");
  await db.query("UPDATE question SET status = 'waiting', opening = NULL");
  await db.query("UPDATE event SET is_current = false WHERE event_id <> 1; UPDATE event SET is_current = true WHERE event_id = 1");
  await db.query(`UPDATE "user" SET active = true, is_candidate = true, nickname = NULL, session_version = 0, first_name = 'พนักงาน', last_name = user_id::text,
    role = CASE WHEN user_id = 1 THEN 'organizer' ELSE 'employee' END`);
  await db.query(`
    INSERT INTO "user" (user_id, first_name, last_name, emp_code, role)
    SELECT i, 'พนักงาน', i::text, 'REHEARSAL-' || i, CASE WHEN i = 1 THEN 'organizer' ELSE 'employee' END
    FROM generate_series(1, 50) AS i ON CONFLICT DO NOTHING
  `);

  const guest = session();
  assert.equal((await guest("state")).status, 401);
  assert.equal((await guest("roster")).status, 401);
  assert.deepEqual((await guest("scores/live")).body, { live: null });
  assert.deepEqual((await post(guest, "auth/identify", { empCode: "UNKNOWN" })).body, { code: "UNKNOWN_CODE" });
  const clients = await Promise.all(employees.map(login));
  const [admin, employee] = clients;
  const browsers = employees.map(() => session());
  await Promise.all([...browsers, admin].map(async (api) => {
    assert.deepEqual((await api("voting")).body, { ballot: null });
  }));
  assert.equal((await post(employee, "admin/unlock", { password })).status, 403);
  assert.equal((await post(admin, "admin/round", { roundId: 1, action: "open" })).status, 403);
  assert.equal((await post(admin, "admin/unlock", { password: "incorrect" })).status, 403);
  assert.equal((await post(admin, "admin/unlock", { password })).status, 201);
  const change = (roundId, action, opening) => post(admin, "admin/round", { roundId, action, opening });
  const vote = (api, roundId, opening, answer) => post(api, "vote", { roundId, opening, answer });
  const clearVotes = (id) => db.query(`
    WITH ballots AS (DELETE FROM vote_point WHERE qid = $1),
         attendance AS (DELETE FROM question_user WHERE qid = $1)
    DELETE FROM question_browser WHERE qid = $1
  `, [id]);
  const { body: initial } = await admin("state");
  assert.deepEqual(initial.rounds.map(({ name }) => name), ["ผู้ชนะการแต่งกาย", "ขวัญใจมหาชน"]);

  await t.test("no-login voting, rollback, browser deduplication, and 50 concurrent votes", async () => {
    assert.equal((await change(1, "open")).status, 201);
    assert.deepEqual((await change(2, "open")).body, { code: "ANOTHER_ROUND_OPEN" });
    const { opening } = await round(admin, 1);
    assert.deepEqual((await vote(guest, 1, opening, 1)).body, { code: "BROWSER_REQUIRED" });
    const [browser] = browsers;
    await db.query('UPDATE "user" SET is_candidate = false WHERE user_id = 50');
    assert.deepEqual((await vote(browser, 1, opening, 50)).body, { code: "INVALID_CANDIDATE" });
    const publicRoster = (await browser("voting/roster")).body;
    assert.equal(publicRoster.length, 49);
    assert.deepEqual(Object.keys(publicRoster[0]).sort(), ["firstName", "id", "lastName", "nickname", "photo"]);
    await db.query('UPDATE "user" SET is_candidate = true WHERE user_id = 50');
    assert.equal((await post(employee, "admin/round", { roundId: 1, action: "close", opening })).status, 403);
    await db.query(`
      CREATE OR REPLACE FUNCTION test_fail_ballot() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'simulated insert failure'; END;
      $$;
      CREATE TRIGGER test_fail_ballot BEFORE INSERT ON vote_point FOR EACH ROW EXECUTE FUNCTION test_fail_ballot()
    `);
    try {
      const failed = await vote(browser, 1, opening, 2);
      assert.equal(failed.status, 500, JSON.stringify(failed.body));
      assert.equal((await browser("voting")).body.ballot.voted, false);
    } finally {
      await db.query("DROP TRIGGER test_fail_ballot ON vote_point; DROP FUNCTION test_fail_ballot()");
    }

    const firstVotes = browsers.map((api, index) => vote(api, 1, opening, (index + 1) % n + 1));
    const results = await Promise.all([...firstVotes, vote(browser, 1, opening, 2)]);
    assert.equal(results.filter((res) => res.status === 201).length, 50);
    assert.deepEqual(results.filter((res) => res.status !== 201).map((res) => res.body), [{ code: "ALREADY_VOTED" }]);
    const live = await round(employee, 1);
    assert.equal(live.total, n);
    assert.ok(live.scores.every((score) => score.rank === 1 && score.count === 1));
    assert.equal((await change(1, "close", opening)).status, 201);
    assert.deepEqual((await vote(browser, 1, opening, 3)).body, { code: "ROUND_CLOSED" });
    assert.deepEqual((await round(employee, 1)).scores, live.scores);
    await inspectClosed(1, true);
    assert.deepEqual((await browser("voting/roster")).body, []);
  });

  await t.test("guests see only ranked participants in the active round", async () => {
    assert.equal((await change(2, "open")).status, 201);
    const { opening } = await round(admin, 2);
    const blank = await guest("scores/live");
    assert.equal(blank.status, 200);
    assert.equal(blank.cache, "private, no-store");
    assert.deepEqual(blank.body.live.round.scores, []);
    assert.deepEqual(blank.body.live.people, []);
    assert.equal((await vote(admin, 2, opening, 2)).status, 201);
    const { live } = (await guest("scores/live?round=1")).body;
    assert.equal(live.round.id, 2);
    assert.equal(live.round.total, 1);
    assert.deepEqual(live.round.scores, [{ id: 2, count: 1, rank: 1 }]);
    assert.deepEqual(live.people.map(({ id, firstName, lastName }) => ({ id, firstName, lastName })),
      [{ id: 2, firstName: "พนักงาน", lastName: "2" }]);
    assert.deepEqual(Object.keys(live.people[0]).sort(), ["firstName", "id", "lastName", "photo"]);
    assert.deepEqual(Object.keys(live.round).sort(), ["eventName", "id", "name", "order", "roundCount", "scores", "status", "total"]);
    assert.equal((await guest(`scores/live?portraits=${live.portraitVersion}`)).body.live.people, null);
    assert.equal((await change(2, "close", opening)).status, 201);
    assert.deepEqual((await guest("scores/live?round=2")).body, { live: null });
    assert.equal((await round(admin, 2)).total, 1);
  });

  await t.test("reopening retains votes and closing reshuffles all answers", async () => {
    await clearVotes(2);
    assert.equal((await change(2, "open")).status, 201);
    const first = (await round(admin, 2)).opening;
    await Promise.all(browsers.slice(0, 30).map(async (api, index) => {
      assert.equal((await vote(api, 2, first, index + 2)).status, 201);
    }));
    assert.equal((await change(2, "close", first)).status, 201);
    assert.equal((await round(admin, 2)).total, 30);
    assert.equal((await change(2, "open")).status, 201);
    const second = (await round(admin, 2)).opening;
    assert.notEqual(second, first);
    assert.deepEqual((await vote(browsers[30], 2, first, 32)).body, { code: "ROUND_CLOSED" });
    assert.deepEqual((await change(2, "close", first)).body, { code: "ROUND_CLOSED" });
    assert.deepEqual((await vote(browsers[0], 2, second, 2)).body, { code: "ALREADY_VOTED" });
    await Promise.all(browsers.slice(30).map(async (api, index) => {
      assert.equal((await vote(api, 2, second, (index + 31) % n + 1)).status, 201);
    }));
    assert.equal((await change(2, "close", second)).status, 201);
    assert.equal((await round(admin, 2)).total, 50);
    await inspectClosed(2, true);
  });

  await t.test("20 samples remove transaction and ordering correlations from current rows", async () => {
    let ctidMatches = 0;
    let uuidMatches = 0;
    for (let sample = 0; sample < 20; sample++) {
      await clearVotes(1);
      await db.query("SELECT change_round(1, 'open', NULL)");
      const opening = (await round(admin, 1)).opening;
      const shift = sample + 1;
      const answer = (voter) => (voter - 1 + shift) % n + 1;
      for (const id of employees) {
        const { rows: [{ result }] } = await db.query("SELECT cast_vote($1, 1, $2, $3) AS result", [id, answer(id), opening]);
        assert.equal(result, "ACCEPTED");
      }
      await db.query("SELECT change_round(1, 'close', $1)", [opening]);
      const { votes, attendance } = await inspectClosed(1);
      const byUuid = votes.toSorted((a, b) => a.vote_id.localeCompare(b.vote_id));
      attendance.forEach(({ user_id: id }, index) => {
        ctidMatches += Number(votes[index].answer === answer(id));
        uuidMatches += Number(byUuid[index].answer === answer(id));
      });
    }
    t.diagnostic(`Observed ${ctidMatches}/1000 ctid-order and ${uuidMatches}/1000 UUID-order matches (random baseline about 20 each)`);
    assert.ok(ctidMatches < 45 && uuidMatches < 45);
  });

  await t.test("private photos are resized, replaceable, and authenticated", async () => {
    const raw = randomBytes(420 * 420 * 3);
    const photo = await sharp(raw, { raw: { width: 420, height: 420, channels: 3 } }).png().toBuffer();
    const upload = (api, body) => api("admin/photo/2", { method: "PUT", body, type: "application/octet-stream" });
    assert.equal((await upload(employee, photo)).status, 403);
    assert.equal((await upload(admin, Buffer.from("bad image"))).status, 400);
    assert.equal((await upload(admin, photo)).status, 200);
    const roster = await employee("roster");
    assert.equal(roster.body.length, 50);
    const updated = roster.body.find((person) => person.id === 2);
    assert.match(updated.photo, /^data:image\/webp;base64,/);
    assert.ok(Buffer.from(updated.photo.split(",")[1], "base64").length <= 14_000);
    await clearVotes(1);
    assert.equal((await change(1, "open")).status, 201);
    const { opening } = await round(admin, 1);
    assert.equal((await vote(admin, 1, opening, 2)).status, 201);
    const { live } = (await guest("scores/live")).body;
    assert.deepEqual(live.people.map(({ id, photo }) => ({ id, photo })), [{ id: 2, photo: updated.photo }]);
    assert.equal((await upload(admin, photo)).status, 200);
    const refreshed = (await guest(`scores/live?portraits=${live.portraitVersion}`)).body.live;
    assert.notEqual(refreshed.portraitVersion, live.portraitVersion);
    assert.equal(refreshed.people.length, 1);
    assert.equal((await change(1, "close", opening)).status, 201);
    assert.equal((await guest("roster")).status, 401);
    assert.equal((await post(employee, "auth/logout")).status, 201);
    assert.equal((await employee("state")).status, 401);
  });

  await t.test("organizer adds voting cards to the current event and opens them with the existing QR", async (scenario) => {
    const newVote = { name: "กิจกรรมทดลองสร้างใหม่", description: "เลือกเพื่อนร่วมงานหนึ่งคน" };
    assert.equal((await post(await login(2), "admin/rounds", newVote)).status, 403);
    const createdIds = [];
    scenario.after(async () => {
      for (const id of createdIds) await clearVotes(id);
      await db.query("DELETE FROM question WHERE qid = ANY($1::integer[])", [createdIds]);
    });
    const before = (await admin("state")).body;
    assert.equal((await change(1, "open")).status, 201);
    const created = await Promise.all(Array.from({ length: 4 }, async (_, index) => {
      const result = await post(admin, "admin/rounds", { ...newVote, name: `${newVote.name} ${index + 1}` });
      if (result.status === 201) createdIds.push(result.body.id);
      assert.equal(result.status, 201, JSON.stringify(result.body));
      assert.equal(result.body.status, "waiting");
      return result.body;
    }));
    assert.deepEqual(created.map(({ order }) => order).sort((a, b) => a - b), [3, 4, 5, 6]);
    const { body: current } = await admin("state");
    assert.deepEqual(current.currentEvent, before.currentEvent);
    assert.equal(current.rounds.length, 6);
    assert.equal(current.rounds[0].status, "open");
    assert.equal(current.rounds[0].total, before.rounds[0].total);

    const { id } = created[0];
    assert.equal((await round(admin, id)).description, newVote.description);
    assert.equal((await change(id, "open")).body.code, "ANOTHER_ROUND_OPEN");
    assert.equal((await change(1, "close", (await round(admin, 1)).opening)).status, 201);
    assert.equal((await change(id, "open")).status, 201);
    const { ballot } = (await guest("voting")).body;
    assert.equal(ballot.id, id);
    assert.equal(ballot.eventName, before.currentEvent.name);
    assert.equal((await vote(guest, id, ballot.opening, 2)).status, 201);
    assert.equal((await guest("scores/live")).body.live.round.total, 1);
    assert.equal((await change(id, "close", ballot.opening)).status, 201);
  });

  await t.test("organizer can reset one voting card and the same browser can vote again", async () => {
    const previous = await round(admin, 2);
    const browser = browsers[1];
    const reset = (api, selected) => post(api, "admin/round", {
      roundId: selected.id, action: "reset", revision: selected.revision,
    });

    assert.equal((await change(1, "open")).status, 201);
    const open = await round(admin, 1);
    assert.equal((await vote(browser, 1, open.opening, 2)).status, 201);
    const { rows: [legacy] } = await db.query("SELECT cast_vote(4, 1, 2, $1) AS result", [open.opening]);
    assert.equal(legacy.result, "ACCEPTED");
    assert.equal((await reset(await login(2), open)).status, 403);
    assert.equal((await reset(admin, open)).status, 201);
    assert.equal((await reset(admin, open)).status, 201);
    const cleared = await round(admin, 1);
    assert.equal(cleared.status, "waiting");
    assert.equal(cleared.opening, null);
    assert.equal(cleared.total, 0);
    const { rows: [receipts] } = await db.query(`
      SELECT (SELECT count(*)::int FROM question_user WHERE qid = 1) AS employees,
        (SELECT count(*)::int FROM question_browser WHERE qid = 1) AS browsers
    `);
    assert.deepEqual(receipts, { employees: 0, browsers: 0 });
    assert.equal((await round(admin, 2)).total, previous.total);
    assert.equal((await vote(browser, 1, open.opening, 2)).body.code, "ROUND_CLOSED");

    assert.equal((await change(1, "open")).status, 201);
    const reopened = await round(admin, 1);
    assert.equal((await reset(admin, open)).body.code, "ROUND_CHANGED");
    assert.equal((await browser("voting")).body.ballot.voted, false);
    assert.equal((await vote(browser, 1, reopened.opening, 2)).status, 201);
    assert.equal((await change(1, "close", reopened.opening)).status, 201);
    assert.equal((await reset(admin, await round(admin, 1))).status, 201);
    assert.equal((await round(admin, 1)).total, 0);
    assert.equal((await round(admin, 2)).total, previous.total);
  });

  await t.test("organizer can delete a voting card with votes and the remaining cards keep consecutive display numbers", async (scenario) => {
    const previous = await round(admin, 2);
    const createdIds = [];
    scenario.after(async () => {
      for (const id of createdIds) await clearVotes(id);
      await db.query("DELETE FROM question WHERE qid = ANY($1::integer[])", [createdIds]);
    });
    async function createCard(name) {
      const result = await post(admin, "admin/rounds", { name, description: "เลือกเพื่อนร่วมงานหนึ่งคน" });
      assert.equal(result.status, 201, JSON.stringify(result.body));
      createdIds.push(result.body.id);
      return result.body;
    }
    const first = await createCard("กิจกรรมที่จะลบ");
    const next = await createCard("กิจกรรมถัดไป");
    const remove = (api, selected) => post(api, "admin/round", {
      roundId: selected.id, action: "delete", revision: selected.revision,
    });
    const waiting = await round(admin, first.id);
    assert.equal((await change(first.id, "open")).status, 201);
    const ballot = (await guest("voting")).body.ballot;
    assert.equal((await vote(guest, first.id, ballot.opening, 2)).status, 201);
    assert.equal((await db.query("SELECT cast_vote(4, $1, 2, $2) AS result", [first.id, ballot.opening]))
      .rows[0].result, "ACCEPTED");
    const open = await round(admin, first.id);
    assert.equal(open.total, 2);
    assert.equal((await remove(await login(2), open)).status, 403);
    assert.equal((await remove(admin, waiting)).body.code, "ROUND_CHANGED");
    assert.equal((await remove(admin, open)).status, 201);
    assert.equal(await round(admin, first.id), undefined);
    assert.deepEqual((await guest("voting")).body, { ballot: null });
    assert.deepEqual((await guest("scores/live")).body, { live: null });
    assert.equal((await vote(guest, first.id, ballot.opening, 2)).body.code, "ROUND_CLOSED");
    assert.equal((await round(admin, 2)).total, previous.total);

    assert.equal((await round(admin, next.id)).order, 3);
    assert.equal((await change(next.id, "open")).status, 201);
    assert.equal((await guest("voting")).body.ballot.order, 3);
    assert.equal((await guest("scores/live")).body.live.round.roundCount, 3);
    assert.equal((await createCard("กิจกรรมหลังลบ")).order, 4);
  });

  await t.test("organizer can manage employee accounts", async () => {
    const employeeAccount = await login(2);
    assert.equal((await employeeAccount("admin/employees")).status, 403);
    const employees = (await admin("admin/employees")).body;
    const organizer = employees.find((person) => person.id === 1);
    const person = employees.find((entry) => entry.id === 2);
    const edit = (entry, changes) => admin(`admin/employees/${entry.id}`, {
      method: "PUT", body: { ...entry, ...changes },
    });
    assert.equal((await edit(organizer, { role: "employee" })).body.code, "LAST_ORGANIZER");
    assert.equal((await edit(person, { empCode: organizer.empCode })).body.code, "DUPLICATE_CODE");
    const ceo = await edit(person, { role: "ceo" });
    assert.equal(ceo.status, 200);
    assert.equal(ceo.body.role, "ceo");
    const ceoState = await employeeAccount("state");
    assert.equal(ceoState.status, 200);
    assert.equal(ceoState.body.viewer.role, "ceo");
    assert.equal((await employeeAccount("roster")).status, 200);
    assert.equal((await post(employeeAccount, "admin/unlock", { password })).status, 403);
    assert.equal((await employeeAccount("admin/employees")).status, 403);
    assert.equal((await edit(person, { firstName: "ทดสอบ", active: false })).status, 200);
    assert.equal((await employeeAccount("state")).status, 401);
    assert.equal((await post(guest, "auth/identify", { empCode: person.empCode })).body.code, "UNKNOWN_CODE");
    assert.equal((await edit(person, { active: true })).status, 200);
    assert.equal((await employeeAccount("state")).status, 401);
    assert.equal((await (await login(2))("state")).status, 200);

    const add = () => post(admin, "admin/employees", {
      firstName: "พนักงาน", lastName: "ทดสอบ", empCode: "REHEARSAL-50", active: true, role: "organizer",
    });
    assert.equal((await add()).body.code, "DUPLICATE_CODE");
    await db.query("TRUNCATE vote_point, question_user, question_browser RESTART IDENTITY");
    await db.query('DELETE FROM "user" WHERE user_id = 50');
    const added = await add();
    assert.equal(added.status, 201);
    assert.equal(added.body.role, "employee");
    assert.equal((await (await login(50))("state")).status, 200);
  });

  await t.test("bulk employee import validates atomically and preserves existing access", async () => {
    const newRow = { empCode: "REHEARSAL-50", firstName: "ทดสอบ", lastName: "นำเข้า", nickname: "ทดลอง" };
    const existing = { empCode: "REHEARSAL-1", firstName: "ชื่อใหม่", lastName: "ทดสอบ" };
    const bulk = (rows) => post(admin, "admin/employees/import", { rows });
    const before = (await admin("admin/employees")).body;
    const organizer = before.find((employee) => employee.id === 1);
    assert.equal((await post(await login(2), "admin/employees/import", { rows: [existing] })).status, 403);
    assert.equal((await bulk([existing, existing])).body.code, "DUPLICATE_CODE");
    assert.equal((await bulk([existing, { ...newRow, lastName: "" }])).status, 400);
    assert.equal((await bulk([existing, { ...newRow, empCode: "REHEARSAL-OVERFLOW" }])).body.code, "ROSTER_FULL");
    assert.deepEqual((await admin("admin/employees")).body.find((employee) => employee.id === 1), organizer);

    await db.query('DELETE FROM "user" WHERE user_id = 50');
    const imported = await bulk([{ ...existing, active: false, role: "employee" }, { ...newRow, role: "organizer" }]);
    assert.equal(imported.status, 201);
    assert.equal(imported.body.created, 1);
    assert.equal(imported.body.updated, 1);
    const updated = imported.body.employees.find((employee) => employee.id === 1);
    assert.deepEqual(updated, { ...organizer, firstName: existing.firstName, lastName: existing.lastName });
    const added = imported.body.employees.find((employee) => employee.empCode === newRow.empCode);
    assert.equal(added.role, "employee");
    assert.equal(added.active, true);
    assert.equal(added.nickname, newRow.nickname);
    const repeated = await bulk([existing, newRow]);
    assert.equal(repeated.body.unchanged, 2);
    assert.equal((await admin("admin/employees")).status, 200);
  });
});
