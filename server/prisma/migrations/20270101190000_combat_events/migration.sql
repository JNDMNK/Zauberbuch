-- AlterTable
ALTER TABLE "Encounter" ADD COLUMN "events" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "Encounter" ADD COLUMN "eventState" TEXT NOT NULL DEFAULT '{}';
