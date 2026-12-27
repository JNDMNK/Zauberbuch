-- AlterTable
ALTER TABLE "MapContainerItem" ADD COLUMN "keyId" TEXT;

-- AlterTable
ALTER TABLE "PartyItem" ADD COLUMN "keyId" TEXT;

-- CreateTable
CREATE TABLE "DoorKey" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DoorKey_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "DoorKey_storyId_idx" ON "DoorKey"("storyId");

