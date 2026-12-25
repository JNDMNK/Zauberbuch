-- Automatischer Nebel ist jetzt die Voreinstellung, auch für vorhandene Karten. Aufgedecktes (fog, fogDetail) bleibt;
-- auf Karten ohne Nebel des Krieges (fogEnabled = 0) ändert sich nichts, bis der DM den Nebel dort einschaltet.
UPDATE "StoryMap" SET "autoFog" = true WHERE "autoFog" = false;
