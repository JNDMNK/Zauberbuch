-- Tisch-Anzeige (TV): geheimer Link-Schlüssel und aktuell gezeigter Inhalt
ALTER TABLE "Story" ADD COLUMN "displayToken" TEXT;
ALTER TABLE "Story" ADD COLUMN "displayState" TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX "Story_displayToken_key" ON "Story"("displayToken");
