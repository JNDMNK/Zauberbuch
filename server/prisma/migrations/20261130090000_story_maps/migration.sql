-- CreateTable
CREATE TABLE "StoryMap" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "cols" INTEGER NOT NULL,
    "rows" INTEGER NOT NULL,
    "shown" BOOLEAN NOT NULL DEFAULT false,
    "fogEnabled" BOOLEAN NOT NULL DEFAULT true,
    "fog" TEXT NOT NULL DEFAULT '',
    "markers" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StoryMap_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "StoryMap_storyId_idx" ON "StoryMap"("storyId");

