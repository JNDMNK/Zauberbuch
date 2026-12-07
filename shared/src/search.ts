/** Schnellsuche (Taste /): Treffer über Zauber, Charaktere, Geschichten, NPCs, Karten, Wiki und Quests */
export const SEARCH_KINDS = ['spell', 'character', 'story', 'npc', 'map', 'quest', 'wiki'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
export interface SearchHitDto {
  kind: SearchKind;
  id: string;
  title: string;
  /** kurze Zusatzangabe (Grad, Geschichte, Rolle …) */
  subtitle: string;
  /** Ziel in der App */
  link: string;
}
