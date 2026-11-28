-- Work 174: home sample collection by the lab's own collectors (module-11 §6, provider-staffed).
-- A slot is an at-centre time or a home-collection window; the two can share a start time.
ALTER TABLE "diagnostic_slots" ADD COLUMN "mode" "FulfillmentMode" NOT NULL DEFAULT 'AT_CENTER';
DROP INDEX "diagnostic_slots_locationId_startAt_key";
CREATE UNIQUE INDEX "diagnostic_slots_locationId_mode_startAt_key" ON "diagnostic_slots" ("locationId", "mode", "startAt");

ALTER TABLE "home_collections" ADD COLUMN "droppedAt" TIMESTAMP(3);
ALTER TABLE "home_collections" ADD COLUMN "failReason" TEXT;
ALTER TABLE "home_collections" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "home_collections_collectorUserId_status_idx" ON "home_collections" ("collectorUserId", "status");
