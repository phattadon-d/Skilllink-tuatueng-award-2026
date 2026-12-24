import "dotenv/config";
import pg from "pg";

export async function withDatabase(work) {
  const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Set DATABASE_URL or DIRECT_DATABASE_URL");
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}
