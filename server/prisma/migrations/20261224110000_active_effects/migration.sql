-- CreateTable
CREATE TABLE "ActiveEffect" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "characterId" TEXT NOT NULL,
    "storyId" TEXT,
    "name" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "untilYear" INTEGER,
    "untilMonth" INTEGER,
    "untilDay" INTEGER,
    "untilHour" INTEGER,
    "rest" TEXT NOT NULL DEFAULT 'none',
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "byDm" BOOLEAN NOT NULL DEFAULT false,
    "endedAt" DATETIME,
    "endReason" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ActiveEffect_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ActiveEffect_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ActiveEffect_characterId_idx" ON "ActiveEffect"("characterId");

-- CreateIndex
CREATE INDEX "ActiveEffect_storyId_idx" ON "ActiveEffect"("storyId");
