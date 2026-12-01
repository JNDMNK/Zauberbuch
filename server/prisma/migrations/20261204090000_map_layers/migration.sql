-- Karten: Übergänge, geteilte Schablonen, schwieriges Gelände, feste Lichtquellen
ALTER TABLE "StoryMap" ADD COLUMN "links" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "StoryMap" ADD COLUMN "templates" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "StoryMap" ADD COLUMN "terrain" TEXT NOT NULL DEFAULT '';
ALTER TABLE "StoryMap" ADD COLUMN "lights" TEXT NOT NULL DEFAULT '[]';
