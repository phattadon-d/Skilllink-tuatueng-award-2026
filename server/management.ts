import { Router } from "express";
import { HttpError, json } from "./http.ts";
import { z } from "zod";
import type { Prisma } from "../generated/prisma/client.ts";
import { employeeRoles } from "../lib/contracts.ts";
import { employeeImportFields } from "../lib/employee-import.ts";
import { requireOrganizer } from "./auth.ts";
import { database } from "./db.ts";
import { validate } from "./validation.ts";

type OrganizerAccount = { id: number; sessionVersion: number };

export function organizerTransaction<T>(organizer: OrganizerAccount, operation: (tx: Prisma.TransactionClient) => Promise<T>) {
  return database().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(73012, 1)`;
    if (!await tx.user.findUnique({
      where: { id: organizer.id, active: true, role: "organizer", sessionVersion: organizer.sessionVersion },
      select: { id: true },
    })) throw new HttpError(403, "ADMIN_REQUIRED");
    return operation(tx);
  }, { timeout: 10_000 });
}

const eventFields = z.object({
  name: z.string().trim().min(1).max(120),
  rounds: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(500),
  })).min(1).max(5),
});
const employeeCreateFields = employeeImportFields.extend({
  active: z.boolean(),
});
const employeeFields = employeeCreateFields.extend({
  role: z.enum(employeeRoles),
});
const employeeSelect = { id: true, firstName: true, lastName: true, nickname: true, empCode: true, role: true, active: true } as const;
const eventSelect = { id: true, name: true, isCurrent: true } as const;
const employeeImport = z.object({ rows: z.array(employeeImportFields).min(1).max(50) });

async function rosterForEdit(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`LOCK TABLE "user" IN SHARE ROW EXCLUSIVE MODE`;
  return tx.user.findMany({ select: employeeSelect, orderBy: { empCode: "asc" } });
}

function availableIds(employees: { id: number }[]) {
  const used = new Set(employees.map((employee) => employee.id));
  return Array.from({ length: 50 }, (_, index) => index + 1).filter((id) => !used.has(id));
}

export const managementRouter = Router();

managementRouter.get("/events", json(async (req) => {
  await requireOrganizer(req);
  return database().event.findMany({ select: eventSelect, orderBy: { id: "desc" } });
}));

managementRouter.post("/events", json(async (req) => {
  const input: unknown = req.body;
  const organizer = await requireOrganizer(req);
  const { name, rounds } = validate(eventFields, input);
  return organizerTransaction(organizer, (tx) => tx.event.create({
    data: { name, rounds: { create: rounds.map((round, i) => ({ ...round, order: i + 1 })) } },
    select: eventSelect,
  }));
}, 201));

managementRouter.post("/events/:id/activate", json(async (req) => {
  const rawId = req.params.id;
  const organizer = await requireOrganizer(req);
  const id = validate(z.number().int().positive().max(2_147_483_647), Number(rawId));
  return organizerTransaction(organizer, async (tx) => {
    const event = await tx.event.findUnique({ where: { id } });
    if (!event) throw new HttpError(404, "UNKNOWN_EVENT");
    if (event.isCurrent) return { ok: true };
    if (await tx.question.findFirst({ where: { status: "open" }, select: { id: true } })) {
      throw new HttpError(409, "ANOTHER_ROUND_OPEN");
    }
    await tx.event.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } });
    await tx.event.update({ where: { id }, data: { isCurrent: true } });
    return { ok: true };
  });
}, 201));

managementRouter.get("/employees", json(async (req) => {
  await requireOrganizer(req);
  return database().user.findMany({ select: employeeSelect, orderBy: { empCode: "asc" } });
}));

managementRouter.post("/employees/import", json(async (req) => {
  const input: unknown = req.body;
  const organizer = await requireOrganizer(req);
  const { rows } = validate(employeeImport, input);
  if (new Set(rows.map((row) => row.empCode)).size !== rows.length) throw new HttpError(409, "DUPLICATE_CODE");
  return organizerTransaction(organizer, async (tx) => {
    const employees = await rosterForEdit(tx);
    const existing = new Map(employees.map((employee) => [employee.empCode, employee]));
    const newRows = rows.filter(({ empCode }) => !existing.has(empCode));
    const freeIds = availableIds(employees);
    if (newRows.length > freeIds.length) throw new HttpError(409, "ROSTER_FULL");

    if (newRows.length) {
      await tx.user.createMany({
        data: newRows.map((row, index) => ({ ...row, id: freeIds[index], role: "employee" })),
      });
    }
    let updated = 0;
    for (const { empCode, firstName, lastName, nickname } of rows) {
      const person = existing.get(empCode);
      if (person && (person.firstName !== firstName || person.lastName !== lastName ||
          (nickname !== undefined && person.nickname !== nickname))) {
        await tx.user.update({ where: { id: person.id }, data: { firstName, lastName, nickname } });
        updated++;
      }
    }
    return {
      created: newRows.length, updated, unchanged: rows.length - newRows.length - updated,
      employees: await tx.user.findMany({ select: employeeSelect, orderBy: { empCode: "asc" } }),
    };
  });
}, 201));

managementRouter.post("/employees", json(async (req) => {
  const input: unknown = req.body;
  const organizer = await requireOrganizer(req);
  const data = validate(employeeCreateFields, input);
  return organizerTransaction(organizer, async (tx) => {
    const rows = await rosterForEdit(tx);
    if (rows.some((row) => row.empCode === data.empCode)) throw new HttpError(409, "DUPLICATE_CODE");
    const [id] = availableIds(rows);
    if (!id) throw new HttpError(409, "ROSTER_FULL");
    return tx.user.create({ data: { ...data, id, role: "employee" }, select: employeeSelect });
  });
}, 201));

managementRouter.put("/employees/:id", json(async (req) => {
  const input: unknown = req.body;
  const rawId = req.params.id;
  const organizer = await requireOrganizer(req);
  const id = validate(z.number().int().min(1).max(50), Number(rawId));
  const data = validate(employeeFields, input);
  return organizerTransaction(organizer, async (tx) => {
    await tx.$executeRaw`LOCK TABLE "user" IN SHARE ROW EXCLUSIVE MODE`;
    const person = await tx.user.findUnique({ where: { id } });
    if (!person) throw new HttpError(404, "UNKNOWN_EMPLOYEE");
    const owner = await tx.user.findUnique({ where: { empCode: data.empCode }, select: { id: true } });
    if (owner && owner.id !== id) throw new HttpError(409, "DUPLICATE_CODE");
    if (person.active && person.role === "organizer" && (!data.active || data.role !== "organizer") &&
        !await tx.user.findFirst({ where: { id: { not: id }, active: true, role: "organizer" }, select: { id: true } })) {
      throw new HttpError(409, "LAST_ORGANIZER");
    }
    const changedOrganizer = (person.role === "organizer") !== (data.role === "organizer");
    const changedAccess = person.empCode !== data.empCode || changedOrganizer || person.active !== data.active;
    return tx.user.update({
      where: { id },
      data: { ...data, sessionVersion: person.sessionVersion + Number(changedAccess) },
      select: employeeSelect,
    });
  });
}));
