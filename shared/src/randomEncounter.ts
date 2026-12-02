import { z } from 'zod';
import { crToXp, encounterDifficulty, normalizeCr, type EncounterRating } from './encounterDifficulty';

/**
 * Zufallsbegegnung: Gebiet + gewünschte Schwierigkeit → Vorschläge, die ins EP-Budget der Gruppe passen.
 * Quellen: eigene Monster-Datenbank des DMs (Feld „Lebensraum“) und eine kleine eingebaute Liste mit Werten aus dem
 * SRD 5.1 (CC-BY-4.0; Namen eingedeutscht, Gebiete von uns zugeordnet).
 */
export const TERRAINS = ['forest', 'grassland', 'hills', 'mountains', 'swamp', 'coast', 'desert', 'arctic', 'underdark', 'urban', 'dungeon'] as const;
export type Terrain = (typeof TERRAINS)[number];
export const RANDOM_DIFFICULTIES = ['low', 'moderate', 'high'] as const;
export type RandomDifficulty = (typeof RANDOM_DIFFICULTIES)[number];

export const randomEncounterSchema = z.object({
  storyId: z.string().min(1).max(64),
  terrain: z.enum(TERRAINS),
  difficulty: z.enum(RANDOM_DIFFICULTIES),
  /** Stufen der Gruppe; leer = Charaktere der Geschichte */
  levels: z.array(z.number().int().min(1).max(20)).max(12).optional(),
  builtin: z.boolean().default(true),
  database: z.boolean().default(true),
});

/** Suchwörter im Feld „Lebensraum“ der eigenen Datenbank (deutsch und englisch) */
export const TERRAIN_WORDS: Record<Terrain, string[]> = {
  forest: ['wald', 'forest', 'dschungel', 'jungle', 'hain'],
  grassland: ['grasland', 'grassland', 'ebene', 'steppe', 'wiese', 'plains', 'feld'],
  hills: ['hügel', 'hill'],
  mountains: ['gebirge', 'berg', 'mountain'],
  swamp: ['sumpf', 'moor', 'swamp', 'marsh'],
  coast: ['küste', 'meer', 'see', 'coast', 'ocean', 'sea', 'strand', 'unterwasser', 'underwater'],
  desert: ['wüste', 'desert'],
  arctic: ['arktis', 'eis', 'schnee', 'polar', 'arctic', 'tundra'],
  underdark: ['unterreich', 'underdark', 'höhle', 'cave'],
  urban: ['stadt', 'dorf', 'urban', 'city', 'town', 'siedlung'],
  dungeon: ['dungeon', 'verlies', 'gewölbe', 'ruine', 'ruin', 'gruft', 'crypt', 'grab'],
};

export interface RandomMonster {
  name: string;
  cr: string;
  ac: number | null;
  hp: number;
  /** Initiativebonus (GES-Modifikator) */
  init: number;
  /** aus der eigenen Datenbank */
  templateId?: string | null;
}
type Builtin = [name: string, cr: string, ac: number, hp: number, init: number, terrains: Terrain[]];

/** eingebaute Monster (SRD 5.1) */
export const BUILTIN_MONSTERS: Builtin[] = [
  ['Schakal', '0', 12, 3, 2, ['grassland', 'desert']],
  ['Kobold', '1/8', 12, 5, 2, ['dungeon', 'underdark', 'mountains', 'forest']],
  ['Bandit', '1/8', 12, 11, 1, ['grassland', 'forest', 'hills', 'urban', 'coast', 'desert']],
  ['Kultist', '1/8', 12, 9, 1, ['urban', 'dungeon']],
  ['Wache', '1/8', 16, 11, 1, ['urban']],
  ['Stammeskrieger', '1/8', 12, 11, 0, ['grassland', 'forest', 'hills', 'desert', 'arctic', 'swamp']],
  ['Riesenratte', '1/8', 12, 7, 2, ['urban', 'dungeon', 'swamp']],
  ['Blutmücke', '1/8', 14, 2, 3, ['forest', 'swamp', 'dungeon', 'underdark']],
  ['Zweigplage', '1/8', 13, 4, 1, ['forest']],
  ['Riesenkrabbe', '1/8', 15, 13, 2, ['coast']],
  ['Goblin', '1/4', 15, 7, 2, ['forest', 'hills', 'grassland', 'dungeon', 'underdark']],
  ['Skelett', '1/4', 13, 13, 2, ['dungeon', 'urban', 'desert']],
  ['Zombie', '1/4', 8, 22, -2, ['dungeon', 'swamp', 'urban']],
  ['Wolf', '1/4', 13, 11, 2, ['forest', 'grassland', 'hills', 'arctic']],
  ['Riesenfledermaus', '1/4', 13, 22, 3, ['underdark', 'forest']],
  ['Rattenschwarm', '1/4', 10, 24, 0, ['urban', 'dungeon']],
  ['Riesenfrosch', '1/4', 11, 18, 1, ['swamp']],
  ['Drow', '1/4', 15, 13, 2, ['underdark']],
  ['Ork', '1/2', 13, 15, 1, ['hills', 'mountains', 'grassland', 'forest', 'underdark', 'arctic']],
  ['Hobgoblin', '1/2', 18, 11, 1, ['forest', 'hills', 'grassland', 'dungeon']],
  ['Gnoll', '1/2', 15, 22, 1, ['grassland', 'desert', 'hills', 'forest']],
  ['Schläger', '1/2', 11, 32, 0, ['urban']],
  ['Späher', '1/2', 13, 16, 2, ['forest', 'grassland', 'hills', 'mountains', 'arctic', 'coast']],
  ['Echsenmensch', '1/2', 15, 22, 0, ['swamp']],
  ['Krokodil', '1/2', 12, 19, 0, ['swamp', 'coast']],
  ['Sahuagin', '1/2', 12, 22, 0, ['coast']],
  ['Schwarzbär', '1/2', 11, 19, 0, ['forest']],
  ['Rostmonster', '1/2', 14, 27, 1, ['underdark', 'dungeon']],
  ['Schatten', '1/2', 12, 16, 2, ['dungeon', 'urban', 'underdark']],
  ['Eismephit', '1/2', 11, 21, 1, ['arctic']],
  ['Staubmephit', '1/2', 12, 17, 2, ['desert']],
  ['Grottenschrat', '1', 16, 27, 2, ['forest', 'hills', 'underdark', 'dungeon']],
  ['Ghul', '1', 12, 22, 2, ['dungeon', 'swamp', 'urban', 'underdark']],
  ['Schreckenswolf', '1', 14, 37, 2, ['forest', 'hills', 'arctic']],
  ['Braunbär', '1', 11, 34, 0, ['forest', 'hills', 'arctic']],
  ['Riesenspinne', '1', 14, 26, 3, ['forest', 'underdark', 'dungeon', 'swamp']],
  ['Harpyie', '1', 11, 38, 1, ['mountains', 'hills', 'coast']],
  ['Animierte Rüstung', '1', 18, 33, 0, ['dungeon']],
  ['Duergar', '1', 16, 26, 0, ['underdark']],
  ['Riesenhyäne', '1', 12, 45, 2, ['grassland', 'desert', 'hills']],
  ['Riesenadler', '1', 13, 26, 3, ['mountains', 'hills', 'coast']],
  ['Hippogreif', '1', 11, 19, 1, ['mountains', 'hills', 'grassland']],
  ['Dryade', '1', 11, 22, 1, ['forest']],
  ['Spion', '1', 12, 27, 2, ['urban']],
  ['Gespenst', '1', 12, 22, 2, ['dungeon', 'urban']],
  ['Riesengeier', '1', 10, 22, 0, ['desert', 'grassland', 'hills']],
  ['Oger', '2', 11, 59, -1, ['hills', 'mountains', 'forest', 'swamp', 'arctic', 'grassland']],
  ['Banditenhauptmann', '2', 15, 65, 3, ['forest', 'hills', 'urban', 'coast', 'grassland']],
  ['Kultfanatiker', '2', 13, 33, 2, ['urban', 'dungeon']],
  ['Priester', '2', 13, 27, 0, ['urban']],
  ['Berserker', '2', 13, 67, 1, ['hills', 'mountains', 'arctic', 'forest', 'grassland']],
  ['Greif', '2', 12, 59, 2, ['mountains', 'hills', 'coast']],
  ['Gargyl', '2', 15, 52, 0, ['dungeon', 'urban', 'mountains']],
  ['Gallertwürfel', '2', 6, 84, -4, ['dungeon', 'underdark']],
  ['Ockergallerte', '2', 8, 45, -2, ['dungeon', 'underdark']],
  ['Mimik', '2', 12, 58, 1, ['dungeon', 'urban']],
  ['Zentaur', '2', 12, 45, 2, ['forest', 'grassland']],
  ['Werratte', '2', 12, 33, 2, ['urban', 'dungeon']],
  ['Ankheg', '2', 14, 39, 0, ['grassland', 'forest']],
  ['Eisbär', '2', 12, 42, 0, ['arctic']],
  ['Säbelzahntiger', '2', 12, 52, 2, ['arctic', 'mountains']],
  ['Meerrow', '2', 13, 45, 0, ['coast']],
  ['Eulenbär', '3', 13, 59, 1, ['forest']],
  ['Mantikor', '3', 14, 68, 3, ['mountains', 'hills', 'desert', 'arctic', 'coast']],
  ['Grabunhold', '3', 14, 45, 2, ['dungeon', 'swamp', 'urban', 'underdark']],
  ['Basilisk', '3', 15, 52, -1, ['mountains', 'underdark', 'dungeon']],
  ['Minotaurus', '3', 14, 76, 0, ['dungeon', 'underdark']],
  ['Höllenhund', '3', 15, 45, 1, ['underdark', 'dungeon', 'mountains']],
  ['Hakenschrecken', '3', 15, 75, 0, ['underdark']],
  ['Riesenskorpion', '3', 15, 52, 1, ['desert']],
  ['Mumie', '3', 11, 58, -1, ['desert', 'dungeon']],
  ['Winterwolf', '3', 13, 75, 1, ['arctic']],
  ['Werwolf', '3', 12, 58, 1, ['forest', 'hills', 'urban']],
  ['Veteran', '3', 17, 58, 1, ['urban', 'grassland', 'hills']],
  ['Ritter', '3', 18, 52, 0, ['urban', 'grassland']],
  ['Doppelgänger', '3', 14, 52, 4, ['urban', 'underdark']],
  ['Blauer Drachennestling', '3', 17, 52, 0, ['desert', 'coast']],
  ['Geist', '4', 11, 45, 1, ['dungeon', 'urban']],
  ['Troll', '5', 15, 84, 1, ['forest', 'hills', 'mountains', 'swamp', 'arctic', 'underdark']],
  ['Hügelriese', '5', 13, 105, -1, ['hills', 'grassland', 'forest']],
  ['Vampirbrut', '5', 15, 82, 3, ['urban', 'dungeon']],
  ['Gladiator', '5', 16, 112, 2, ['urban']],
  ['Lindwurm', '6', 13, 110, 0, ['mountains', 'hills']],
  ['Magier', '6', 12, 40, 2, ['urban', 'dungeon']],
  ['Junger weißer Drache', '6', 17, 133, 0, ['arctic']],
  ['Assassine', '8', 15, 78, 3, ['urban']],
  ['Frostriese', '8', 15, 138, -1, ['arctic', 'mountains']],
];

export const builtinFor = (terrain: Terrain): RandomMonster[] => BUILTIN_MONSTERS.filter((m) => m[5].includes(terrain)).map(([name, cr, ac, hp, init]) => ({ name, cr, ac, hp, init }));
export const habitatMatches = (habitat: string, terrain: Terrain) => TERRAIN_WORDS[terrain].some((w) => habitat.toLowerCase().includes(w));

export interface EncounterSuggestion {
  groups: (RandomMonster & { count: number })[];
  totalXp: number;
  rating: EncounterRating;
}

/** bis zu `n` verschiedene Vorschläge; `rnd` austauschbar (Tests) */
export function suggestEncounters(levels: number[], difficulty: RandomDifficulty, pool: RandomMonster[], n = 3, rnd: () => number = Math.random): EncounterSuggestion[] {
  const usable = pool.filter((m) => normalizeCr(m.cr) && (crToXp(m.cr) ?? 0) > 0);
  if (!levels.length || !usable.length) return [];
  const { budget } = encounterDifficulty(levels, []);
  const max = budget[difficulty];
  const min = difficulty === 'low' ? budget.low / 2 : difficulty === 'moderate' ? budget.low : budget.moderate;
  const xp = (m: RandomMonster) => crToXp(m.cr)!;
  const pick = <T>(list: T[]) => list[Math.floor(rnd() * list.length)];
  const out: EncounterSuggestion[] = [];
  const seen = new Set<string>();
  for (let tries = 0; tries < 400 && out.length < n; tries++) {
    // Hauptgegner: zwischen 15 % und 100 % des Budgets
    const mains = usable.filter((m) => xp(m) <= max && xp(m) >= max * 0.15);
    const main = pick(mains.length ? mains : usable.filter((m) => xp(m) <= max));
    if (!main) break;
    const maxCount = Math.min(8, Math.floor(max / xp(main)));
    const count = 1 + Math.floor(rnd() * maxCount);
    const groups = [{ ...main, count }];
    let total = xp(main) * count;
    // manchmal Begleiter dazu
    const rest = max - total;
    if (rest > 0 && rnd() < 0.6) {
      const minions = usable.filter((m) => m.name !== main.name && xp(m) <= rest && xp(m) < xp(main));
      const mi = minions.length ? pick(minions) : null;
      if (mi) {
        const c = 1 + Math.floor(rnd() * Math.min(6, Math.floor(rest / xp(mi))));
        groups.push({ ...mi, count: c });
        total += xp(mi) * c;
      }
    }
    if (total <= max && total > min) {
      const key = groups.map((g) => `${g.name}×${g.count}`).sort().join('+');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ groups, totalXp: total, rating: encounterDifficulty(levels, groups.flatMap((g) => Array(g.count).fill(g.cr))).rating });
    }
  }
  return out.sort((a, b) => b.totalXp - a.totalXp);
}

