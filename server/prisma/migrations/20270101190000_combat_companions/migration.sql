-- AlterTable
ALTER TABLE "Combatant" ADD COLUMN "masterId" TEXT REFERENCES "Character" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Combatant" ADD COLUMN "companionRid" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE INDEX "Combatant_masterId_idx" ON "Combatant"("masterId");
