-- CreateTable
CREATE TABLE "Faction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "reputation" INTEGER NOT NULL DEFAULT 0,
    "public" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Faction_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SessionPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "steps" TEXT NOT NULL DEFAULT '[]',
    "current" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SessionPlan_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Quests: Teilziele, Folgequest, Ruf-Änderungen, Abschlussdatum der Spielwelt
ALTER TABLE "Quest" ADD COLUMN "objectives" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "Quest" ADD COLUMN "nextQuestId" TEXT;
ALTER TABLE "Quest" ADD COLUMN "reputation" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "Quest" ADD COLUMN "doneYear" INTEGER;
ALTER TABLE "Quest" ADD COLUMN "doneMonth" INTEGER;
ALTER TABLE "Quest" ADD COLUMN "doneDay" INTEGER;

-- CreateIndex
CREATE INDEX "Faction_storyId_idx" ON "Faction"("storyId");

-- CreateIndex
CREATE INDEX "SessionPlan_storyId_idx" ON "SessionPlan"("storyId");

