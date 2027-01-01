-- CreateTable
CREATE TABLE "MapStroke" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mapId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "thick" BOOLEAN NOT NULL DEFAULT false,
    "arrow" BOOLEAN NOT NULL DEFAULT false,
    "points" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MapStroke_mapId_fkey" FOREIGN KEY ("mapId") REFERENCES "StoryMap" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MapStroke_mapId_idx" ON "MapStroke"("mapId");
