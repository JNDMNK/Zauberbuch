-- CreateTable
CREATE TABLE "DiceStat" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "characterName" TEXT NOT NULL DEFAULT '',
    "rolls" INTEGER NOT NULL DEFAULT 0,
    "d20Rolls" INTEGER NOT NULL DEFAULT 0,
    "d20Sum" INTEGER NOT NULL DEFAULT 0,
    "nat20" INTEGER NOT NULL DEFAULT 0,
    "nat1" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DiceStat_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DiceStat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "DiceStat_storyId_userId_characterName_key" ON "DiceStat"("storyId", "userId", "characterName");
