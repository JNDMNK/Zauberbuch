-- Dächer über Gebäuden: vorhandene Karten bleiben, wie sie sind, bis der DM den Schalter umlegt
ALTER TABLE "StoryMap" ADD COLUMN "roofs" BOOLEAN NOT NULL DEFAULT false;
