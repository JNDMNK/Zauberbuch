-- CreateTable
CREATE TABLE "CharacterVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "characterId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'auto',
    "label" TEXT NOT NULL DEFAULT '',
    "data" TEXT NOT NULL,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CharacterVersion_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CharacterVersion_characterId_createdAt_idx" ON "CharacterVersion"("characterId", "createdAt");

