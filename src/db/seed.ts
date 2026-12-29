import { generateId, pool, query, queryOne } from "../lib/db";
import { LIFECHART_DEFAULT_PRODUCTS } from "../lib/lifechart-catalog";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS "User" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT UNIQUE,
  "registeredIp" TEXT,
  "lastLoginIp" TEXT,
  "passwordHash" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'AGENT',
  "approvalStatus" TEXT NOT NULL DEFAULT 'APPROVED',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "pausedByManager" BOOLEAN NOT NULL DEFAULT false,
  "lastSeenAt" TIMESTAMPTZ,
  "leadsAllowed" INTEGER,
  "dailyTargetAmount" DOUBLE PRECISION NOT NULL DEFAULT 5000,
  "monthlyTargetAmount" DOUBLE PRECISION NOT NULL DEFAULT 150000,
  "pendingPasswordHash" TEXT,
  "passwordResetRequestedAt" TIMESTAMPTZ,
  "resetOtpHash" TEXT,
  "resetOtpExpiresAt" TIMESTAMPTZ,
  "resetOtpAttempts" INTEGER NOT NULL DEFAULT 0,
  "tokenVersion" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "monthlyTargetAmount" DOUBLE PRECISION NOT NULL DEFAULT 150000;
CREATE INDEX IF NOT EXISTS "User_role_approvalStatus_isActive_idx" ON "User"("role", "approvalStatus", "isActive");
ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_registeredIp_key";
CREATE UNIQUE INDEX IF NOT EXISTS "User_registeredIp_active_key" ON "User"("registeredIp") WHERE "registeredIp" IS NOT NULL AND "approvalStatus" IN ('APPROVED', 'PENDING');

CREATE TABLE IF NOT EXISTS "DistributionState" (
  "id" INTEGER PRIMARY KEY DEFAULT 1,
  "lastAssignedUserId" TEXT,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "Lead" (
  "id" TEXT PRIMARY KEY,
  "gmailMessageId" TEXT UNIQUE,
  "source" TEXT NOT NULL DEFAULT 'GMAIL',
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "email" TEXT,
  "campaignName" TEXT,
  "formName" TEXT,
  "city" TEXT,
  "disease" TEXT,
  "notes" TEXT,
  "rawEmailSnippet" TEXT,
  "status" TEXT NOT NULL DEFAULT 'NEW',
  "assignedAgentId" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
  "assignedAt" TIMESTAMPTZ,
  "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "callbackAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "disease" TEXT;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "callbackAt" TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS "Lead_status_idx" ON "Lead"("status");
CREATE INDEX IF NOT EXISTS "Lead_assignedAgentId_idx" ON "Lead"("assignedAgentId");
CREATE INDEX IF NOT EXISTS "Lead_receivedAt_idx" ON "Lead"("receivedAt");
CREATE INDEX IF NOT EXISTS "Lead_callbackAt_idx" ON "Lead"("callbackAt");

CREATE TABLE IF NOT EXISTS "CallLog" (
  "id" TEXT PRIMARY KEY,
  "leadId" TEXT NOT NULL REFERENCES "Lead"("id") ON DELETE CASCADE,
  "agentId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "outcome" TEXT NOT NULL,
  "notes" TEXT,
  "calledAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "CallLog_leadId_idx" ON "CallLog"("leadId");

CREATE TABLE IF NOT EXISTS "Order" (
  "id" TEXT PRIMARY KEY,
  "leadId" TEXT NOT NULL REFERENCES "Lead"("id") ON DELETE CASCADE,
  "agentId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "managerId" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
  "productName" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "totalAmount" DOUBLE PRECISION NOT NULL,
  "shippingAddress" TEXT NOT NULL,
  "shippingArea" TEXT,
  "shippingCity" TEXT,
  "shippingState" TEXT,
  "shippingPincode" TEXT,
  "paymentMethod" TEXT NOT NULL DEFAULT 'COD',
  "tokenAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'PENDING_CONFIRMATION',
  "courierName" TEXT,
  "trackingNumber" TEXT,
  "shipmentStatus" TEXT,
  "managerNotes" TEXT,
  "confirmationRemarks" TEXT,
  "orderSource" TEXT,
  "confirmedAt" TIMESTAMPTZ,
  "dispatchedAt" TIMESTAMPTZ,
  "deliveredAt" TIMESTAMPTZ,
  "rtoAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "shipmentStatus" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "shippingArea" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMPTZ;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "rtoAt" TIMESTAMPTZ;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT NOT NULL DEFAULT 'COD';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "tokenAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "confirmationRemarks" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "orderSource" TEXT;
ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS "Order_leadId_key";
DROP INDEX IF EXISTS "Order_leadId_key";
CREATE INDEX IF NOT EXISTS "Order_leadId_idx" ON "Order"("leadId");
CREATE INDEX IF NOT EXISTS "Order_status_idx" ON "Order"("status");
CREATE INDEX IF NOT EXISTS "Order_agentId_idx" ON "Order"("agentId");
CREATE INDEX IF NOT EXISTS "Order_createdAt_idx" ON "Order"("createdAt");
CREATE INDEX IF NOT EXISTS "Order_dispatchedAt_idx" ON "Order"("dispatchedAt");

CREATE TABLE IF NOT EXISTS "OrderItem" (
  "id" TEXT PRIMARY KEY,
  "orderId" TEXT NOT NULL REFERENCES "Order"("id") ON DELETE CASCADE,
  "productId" TEXT,
  "productName" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unitPrice" DOUBLE PRECISION NOT NULL,
  "lineTotal" DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS "OrderLog" (
  "id" TEXT PRIMARY KEY,
  "orderId" TEXT NOT NULL REFERENCES "Order"("id") ON DELETE CASCADE,
  "actorId" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
  "actorName" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "details" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "OrderLog_orderId_idx" ON "OrderLog"("orderId");

CREATE TABLE IF NOT EXISTS "Product" (
  "id" TEXT PRIMARY KEY,
  "title" TEXT NOT NULL,
  "handle" TEXT NOT NULL UNIQUE,
  "productType" TEXT,
  "price" DOUBLE PRECISION NOT NULL,
  "imageUrl" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "GmailConnection" (
  "id" INTEGER PRIMARY KEY DEFAULT 1,
  "authMethod" TEXT NOT NULL DEFAULT 'IMAP',
  "emailAddress" TEXT,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "expiryDate" BIGINT,
  "imapHost" TEXT,
  "imapPort" INTEGER,
  "imapPassword" TEXT,
  "lastImapUid" INTEGER,
  "imapUidValidity" INTEGER,
  "searchQuery" TEXT NOT NULL DEFAULT 'from:facebookmail.com OR from:privyr.com OR subject:"New lead" OR subject:"Assigned Lead"',
  "lastSyncedAt" TIMESTAMPTZ,
  "autoSyncEnabled" BOOLEAN NOT NULL DEFAULT true,
  "autoSyncIntervalMinutes" INTEGER NOT NULL DEFAULT 2,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ShiprocketConfig" (
  "id" INTEGER PRIMARY KEY DEFAULT 1,
  "email" TEXT,
  "password" TEXT,
  "pickupPostcode" TEXT NOT NULL DEFAULT '110030',
  "token" TEXT,
  "tokenFetchedAt" TIMESTAMPTZ,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "PincodeCache" (
  "pincode" TEXT PRIMARY KEY,
  "valid" BOOLEAN NOT NULL,
  "city" TEXT,
  "state" TEXT,
  "area" TEXT,
  "areas" JSONB,
  "message" TEXT NOT NULL,
  "checkedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE "PincodeCache" ADD COLUMN IF NOT EXISTS "area" TEXT;
ALTER TABLE "PincodeCache" ADD COLUMN IF NOT EXISTS "areas" JSONB;

CREATE TABLE IF NOT EXISTS "SyncLog" (
  "id" TEXT PRIMARY KEY,
  "triggeredBy" TEXT NOT NULL,
  "messagesScanned" INTEGER NOT NULL DEFAULT 0,
  "leadsCreated" INTEGER NOT NULL DEFAULT 0,
  "duplicatesSkipped" INTEGER NOT NULL DEFAULT 0,
  "errors" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "SyncLog_createdAt_idx" ON "SyncLog"("createdAt");
`;

async function main() {
  await query(SCHEMA_SQL);

  const existing = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS "count" FROM "Product"`
  );
  if ((existing?.count ?? 0) > 0) {
    console.log("Database already seeded. Skipping.");
    return;
  }

  const defaultQuery =
    process.env.GMAIL_DEFAULT_QUERY ||
    'from:facebookmail.com OR from:privyr.com OR subject:"New lead" OR subject:"Assigned Lead"';

  await query(
    `INSERT INTO "GmailConnection" ("id", "searchQuery", "updatedAt")
     VALUES (1, $1, NOW())
     ON CONFLICT ("id") DO NOTHING`,
    [defaultQuery]
  );

  await query(
    `INSERT INTO "DistributionState" ("id", "lastAssignedUserId", "updatedAt")
     VALUES (1, NULL, NOW())
     ON CONFLICT ("id") DO UPDATE SET "lastAssignedUserId" = NULL, "updatedAt" = NOW()`
  );

  const handles = LIFECHART_DEFAULT_PRODUCTS.map((item) => item.handle);
  await query(
    `DELETE FROM "Product" WHERE NOT ("handle" = ANY($1::text[]))`,
    [handles]
  );

  for (const item of LIFECHART_DEFAULT_PRODUCTS) {
    await query(
      `INSERT INTO "Product" ("id", "title", "handle", "productType", "price", "imageUrl", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, NULL, NOW(), NOW())
       ON CONFLICT ("handle") DO UPDATE
       SET "title" = EXCLUDED."title",
           "productType" = EXCLUDED."productType",
           "price" = EXCLUDED."price",
           "imageUrl" = NULL,
           "updatedAt" = NOW()`,
      [item.id, item.title, item.handle, item.productType, item.price]
    );
  }

  console.log("Seeded Guttify Dashboard PostgreSQL database.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await pool.end();
  });
