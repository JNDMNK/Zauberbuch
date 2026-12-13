-- AlterTable
ALTER TABLE "StoryMap" ADD COLUMN "soundId" TEXT;
ALTER TABLE "StoryMap" ADD COLUMN "weather" TEXT NOT NULL DEFAULT 'keep';
