-- CreateTable
CREATE TABLE "GameNight" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storyId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "present" TEXT NOT NULL DEFAULT '[]',
    "planId" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" DATETIME,
    CONSTRAINT "GameNight_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "GameNight_storyId_startedAt_idx" ON "GameNight"("storyId", "startedAt");
