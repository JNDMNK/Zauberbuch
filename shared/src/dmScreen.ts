/** DM-Bildschirm: Überblick über die Gruppe einer Geschichte (nur für den DM) */
export interface DmScreenCharacterDto {
  id: string;
  name: string;
  owner: string;
  classLevel: string;
  level: number;
  ac: string;
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
  speed: string;
  /** passive Werte: 10 + Fertigkeitsbonus */
  passivePerception: number;
  passiveInsight: number;
  passiveInvestigation: number;
  spellSaveDc: number | null;
  darkvision: number;
  languages: string;
  inspiration: boolean;
  concentration: string | null;
  wildShape: string | null;
  /** laufende Effekte, auch verdeckte */
  effects: { id: string; name: string; note: string; remaining: number | null; hidden: boolean }[];
  deathSaves: { successes: number; failures: number } | null;
}

export interface DmScreenDto {
  storyId: string;
  storyName: string;
  characters: DmScreenCharacterDto[];
  /** laufender Kampf der Geschichte (neuester, nicht beendet) */
  encounter: { id: string; name: string; round: number; turn: string | null } | null;
}
