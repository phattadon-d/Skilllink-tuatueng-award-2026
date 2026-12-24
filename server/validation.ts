import type { z } from "zod";
import { HttpError } from "./http.ts";

export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(400, "INVALID_INPUT");
  return result.data;
}
