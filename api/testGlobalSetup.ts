import "dotenv/config";
import mysql from "mysql2/promise";
import { pool } from "./index";
import { purgeTestLeftovers } from "./testDbCleanup";

let lock: mysql.Connection | null = null;
let keepAlive: NodeJS.Timeout | undefined;

function dbConfig() {
  return {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === "false" ? undefined : { minVersion: "TLSv1.2" as const },
    enableKeepAlive: true,
    connectTimeout: 20_000,
  };
}

export async function setup() {
  lock = await mysql.createConnection(dbConfig());
  const [rows] = await lock.query<mysql.RowDataPacket[]>(`SELECT GET_LOCK('pallet_os_vitest', 180) AS locked`);
  if (Number(rows[0]?.locked) !== 1) throw new Error("Could not lock pallet_os_vitest: another test run is using the shared DB");
  // TiDB drops idle connections, and the lock would go with it.
  keepAlive = setInterval(() => void lock?.query("SELECT 1").catch(() => undefined), 60_000);
  await purgeTestLeftovers();
}

export async function teardown() {
  clearInterval(keepAlive);
  await purgeTestLeftovers().catch((error) => {
    console.error("[test cleanup]", error instanceof Error ? error.message : error);
  });
  await pool.end().catch(() => undefined);
  if (lock) {
    await lock.query(`SELECT RELEASE_LOCK('pallet_os_vitest')`).catch(() => undefined);
    await lock.end().catch(() => undefined);
    lock = null;
  }
}
