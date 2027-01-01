-- Weg einer Reise auf einer Karte: JSON [{ x, y }] in Anteilen des Bildes; Spieler sehen auf Wunsch nur das Zurückgelegte
ALTER TABLE "Journey" ADD COLUMN "mapId" TEXT REFERENCES "StoryMap" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Journey" ADD COLUMN "route" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "Journey" ADD COLUMN "routeAhead" BOOLEAN NOT NULL DEFAULT true;
CREATE INDEX "Journey_mapId_idx" ON "Journey"("mapId");
