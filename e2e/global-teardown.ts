import { db, fixture, purge } from "./db";

export default async function globalTeardown() {
  if (process.env.E2E_KEEP === "1") return;
  const conn = await db();
  try {
    await purge(conn, fixture().stamp);
  } finally {
    await conn.end();
  }
}
