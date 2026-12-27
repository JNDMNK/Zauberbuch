-- Ausschnitt der Karte auf der Tisch-Anzeige: JSON { mode, frame }, leer = automatisch folgen
ALTER TABLE "StoryMap" ADD COLUMN "tvView" TEXT NOT NULL DEFAULT '';
