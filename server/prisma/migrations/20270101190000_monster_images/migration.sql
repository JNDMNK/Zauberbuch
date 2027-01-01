-- AlterTable
ALTER TABLE "Combatant" ADD COLUMN "npcId" TEXT;

-- CreateTable
CREATE TABLE "MonsterImage" (
    "templateId" TEXT NOT NULL PRIMARY KEY,
    "data" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    CONSTRAINT "MonsterImage_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "MonsterTemplate" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
