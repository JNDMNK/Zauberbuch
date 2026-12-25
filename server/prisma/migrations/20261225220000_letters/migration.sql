-- AlterTable
ALTER TABLE "StoryMap" ADD COLUMN "letters" TEXT NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "PartyItem" ADD COLUMN "letterId" TEXT;

-- CreateTable
CREATE TABLE "Letter" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "imageUrl" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'letter',
    "sender" TEXT NOT NULL DEFAULT '',
    "stays" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Letter_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Letter_storyId_idx" ON "Letter"("storyId");

