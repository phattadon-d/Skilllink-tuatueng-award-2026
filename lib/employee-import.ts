import { z } from "zod";
import type { ManagedEmployee } from "./contracts";

export const employeeImportFields = z.object({
  empCode: z.string().trim().min(1).max(80),
  firstName: z.string().trim().min(1).max(70),
  lastName: z.string().trim().min(1).max(70),
  nickname: z.string().trim().max(70).transform((name) => name || null).nullable().optional(),
});

export type EmployeeImportRow = z.infer<typeof employeeImportFields>;

export interface EmployeeImportResult {
  created: number;
  updated: number;
  unchanged: number;
  employees: ManagedEmployee[];
}
