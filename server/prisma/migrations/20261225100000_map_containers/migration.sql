-- CreateTable
CREATE TABLE "MapContainer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mapId" TEXT NOT NULL,
    "thingId" TEXT,
    "name" TEXT NOT NULL,
    "x" REAL NOT NULL,
    "y" REAL NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "pp" INTEGER NOT NULL DEFAULT 0,
    "gp" INTEGER NOT NULL DEFAULT 0,
    "ep" INTEGER NOT NULL DEFAULT 0,
    "sp" INTEGER NOT NULL DEFAULT 0,
    "cp" INTEGER NOT NULL DEFAULT 0,
    "openFor" TEXT NOT NULL DEFAULT '[]',
    "taken" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MapContainer_mapId_fkey" FOREIGN KEY ("mapId") REFERENCES "StoryMap" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MapContainerItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "containerId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "qty" INTEGER NOT NULL DEFAULT 1,
    "magicItemId" TEXT,
    "catalogId" TEXT,
    CONSTRAINT "MapContainerItem_containerId_fkey" FOREIGN KEY ("containerId") REFERENCES "MapContainer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "MapContainer_mapId_thingId_key" ON "MapContainer"("mapId", "thingId");

-- CreateIndex
CREATE INDEX "MapContainerItem_containerId_idx" ON "MapContainerItem"("containerId");

