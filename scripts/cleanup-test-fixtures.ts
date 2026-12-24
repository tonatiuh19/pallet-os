import "dotenv/config";
import { purgeTestLeftovers } from "../api/testDbCleanup";

const dryRun = process.argv.includes("--dry-run");

if (dryRun) {
  console.log("Dry run. This would delete tenants whose slug starts with po-, plus @example.test and @example.com users and OTP rows.");
  process.exit(0);
}

const removed = await purgeTestLeftovers();
console.log(`Purged test tenants: ${removed.tenants.length ? removed.tenants.join(", ") : "(none)"}`);
process.exit(0);
