-- AlterTable
ALTER TABLE "StoryMap" ADD COLUMN "starts" TEXT NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "Combatant" ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Combatant" ADD COLUMN "abilities" TEXT NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "CombatLog" ADD COLUMN "secret" BOOLEAN NOT NULL DEFAULT false;
