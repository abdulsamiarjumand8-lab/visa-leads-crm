// Runs a real PostgreSQL server inside this project folder for local development.
// No system install needed. Data lives in ./.pgdata (ignored by git).
// Usage: npm run db:start   (leave this window open; Ctrl+C to stop)
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import path from "node:path";

const dataDir = path.resolve(".pgdata");
const port = Number(process.env.DEV_DB_PORT || 5433);
const firstRun = !fs.existsSync(path.join(dataDir, "PG_VERSION"));

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
  // UTF-8 so emoji and Urdu text can be stored (Windows would otherwise default to WIN1252)
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
});

if (firstRun) await pg.initialise();
await pg.start();
for (const db of ["visacrm", "visacrm_test"]) {
  try {
    await pg.createDatabase(db);
    console.log(`Created database ${db}`);
  } catch {
    /* already exists */
  }
}
console.log(`PostgreSQL running on port ${port}. Press Ctrl+C to stop.`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
