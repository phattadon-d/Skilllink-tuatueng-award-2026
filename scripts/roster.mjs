import { readFile } from "node:fs/promises";
import { z } from "zod";
import { employeeRoles } from "../lib/contracts.ts";
import { withDatabase } from "./database.mjs";

const schema = z.array(z.object({
  emp_code: z.string().trim().min(1).max(80),
  first_name: z.string().trim().min(1).max(70),
  last_name: z.string().trim().min(1).max(70),
  role: z.enum(employeeRoles),
})).min(2).max(50).refine((rows) =>
  rows.some((row) => row.role === "organizer") && new Set(rows.map((row) => row.emp_code)).size === rows.length,
  "Provide unique employee codes and at least one organizer");

const path = process.argv[2];
if (!path) throw new Error("Usage: npm run db:roster -- <private-roster.json>");
const roster = schema.parse(JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, "")));

await withDatabase(async (client) => {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(73012, 1)");
    const { rows: [readiness] } = await client.query(`
      SELECT EXISTS (SELECT 1 FROM question WHERE status <> 'waiting')
          OR EXISTS (SELECT 1 FROM question_user) AS started
    `);
    if (readiness.started) throw new Error("Import the roster before opening any rounds");
    await client.query('LOCK TABLE "user" IN SHARE ROW EXCLUSIVE MODE');
    const { rows } = await client.query('SELECT user_id, emp_code FROM "user"');
    const existing = new Map(rows.map((row) => [row.emp_code, row.user_id]));
    const incoming = new Set(roster.map((row) => row.emp_code));
    if (rows.some((row) => !incoming.has(row.emp_code))) {
      throw new Error("The roster omits existing accounts. Check the input before updating the event roster.");
    }
    const used = new Set(existing.values());
    const free = Array.from({ length: 50 }, (_, i) => i + 1).filter((id) => !used.has(id));
    for (const person of roster) {
      const id = existing.get(person.emp_code) ?? free.shift();
      await client.query(`
        INSERT INTO "user" (user_id, emp_code, first_name, last_name, role) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (emp_code) DO UPDATE SET
          first_name = excluded.first_name, last_name = excluded.last_name, role = excluded.role
      `, [id, person.emp_code, person.first_name, person.last_name, person.role]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
});
console.log(`Imported ${roster.length} employees.`);
