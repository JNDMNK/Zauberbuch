-- Kurze Geräusche auf Knopfdruck: Audiodateien, die über der Musik spielen (bestehende Dateien bleiben Musik)
ALTER TABLE "StorySound" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'music';
