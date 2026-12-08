import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const databaseUrl = process.env.DATABASE_URL || "file:/app/data/crm.db";
if (!databaseUrl.startsWith("file:")) {
  process.exit(0);
}

let dbPath = databaseUrl.slice("file:".length).split("?")[0];
if (!path.isAbsolute(dbPath)) {
  dbPath = path.resolve(process.cwd(), "prisma", dbPath);
}

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

if (process.env.AUTO_DB_PUSH !== "false") {
  const db = new DatabaseSync(dbPath);
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='User'")
    .get();
  if (!row) {
    console.log("[entrypoint] Initializing SQLite schema from prisma/init.sql...");
    const initSql = fs.readFileSync(path.resolve(process.cwd(), "prisma/init.sql"), "utf8");
    db.exec(initSql);
  } else {
    const existingCols = new Set(
      db.prepare('PRAGMA table_info("User")').all().map((c) => c.name)
    );
    const additiveUserColumns = [
      ["pendingPasswordHash", 'ALTER TABLE "User" ADD COLUMN "pendingPasswordHash" TEXT'],
      [
        "passwordResetRequestedAt",
        'ALTER TABLE "User" ADD COLUMN "passwordResetRequestedAt" DATETIME',
      ],
      ["resetOtpHash", 'ALTER TABLE "User" ADD COLUMN "resetOtpHash" TEXT'],
      ["resetOtpExpiresAt", 'ALTER TABLE "User" ADD COLUMN "resetOtpExpiresAt" DATETIME'],
    ];
    for (const [col, sql] of additiveUserColumns) {
      if (!existingCols.has(col)) {
        console.log(`[entrypoint] Adding column User.${col}...`);
        db.exec(sql);
      }
    }
  }
  db.close();
}
