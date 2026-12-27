-- AlterTable
ALTER TABLE "MagicItem" ADD COLUMN "unknownName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "MagicItem" ADD COLUMN "unknownNameEn" TEXT NOT NULL DEFAULT '';
ALTER TABLE "MagicItem" ADD COLUMN "unknownDescription" TEXT NOT NULL DEFAULT '';
ALTER TABLE "MagicItem" ADD COLUMN "unknownDescriptionEn" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "PartyItem" ADD COLUMN "magicItemId" TEXT;

-- CreateTable
CREATE TABLE "MagicItemReveal" (
    "itemId" TEXT NOT NULL,
    "storyId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("itemId", "storyId"),
    CONSTRAINT "MagicItemReveal_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "MagicItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MagicItemReveal_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MagicItemReveal_storyId_idx" ON "MagicItemReveal"("storyId");
