-- CreateTable
CREATE TABLE "Journey" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "from" TEXT NOT NULL DEFAULT '',
    "to" TEXT NOT NULL DEFAULT '',
    "distance" REAL NOT NULL,
    "travelled" REAL NOT NULL DEFAULT 0,
    "pace" TEXT NOT NULL DEFAULT 'normal',
    "terrain" TEXT NOT NULL DEFAULT 'grassland',
    "difficult" BOOLEAN NOT NULL DEFAULT false,
    "encounterChance" INTEGER NOT NULL DEFAULT 15,
    "rations" BOOLEAN NOT NULL DEFAULT true,
    "showWeather" BOOLEAN NOT NULL DEFAULT false,
    "public" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "days" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Journey_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Journey_storyId_idx" ON "Journey"("storyId");
