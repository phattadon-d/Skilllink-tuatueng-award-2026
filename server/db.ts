import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";

const runtime = globalThis as typeof globalThis & { awardsDatabase?: PrismaClient };

export function database() {
  if (!runtime.awardsDatabase) {
    const connectionString = (process.env.VERCEL === "1" ? process.env.PG_CON_DATABASE_URL_POOLED : undefined) ||
      process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is required");
    const adapter = new PrismaPg({
      connectionString,
      max: 10,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 10_000,
    });
    runtime.awardsDatabase = new PrismaClient({ adapter, errorFormat: "minimal" });
  }
  return runtime.awardsDatabase;
}
