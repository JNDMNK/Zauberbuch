-- Kampf: Zug-Tracker, legendäre Aktionen/Resistenzen, Rettungswurf-Anforderung
ALTER TABLE "Combatant" ADD COLUMN "turnState" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Combatant" ADD COLUMN "legendaryMax" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Combatant" ADD COLUMN "legendaryUsed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Combatant" ADD COLUMN "resistMax" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Combatant" ADD COLUMN "resistUsed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Encounter" ADD COLUMN "saveRequest" TEXT NOT NULL DEFAULT '';
