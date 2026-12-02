-- CreateTable
CREATE TABLE "StorySound" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BLOB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StorySound_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "StorySound_storyId_idx" ON "StorySound"("storyId");

-- Geräuschkulisse/Wetter der Tisch-Anzeige
ALTER TABLE "Story" ADD COLUMN "displayAmbience" TEXT NOT NULL DEFAULT '';
