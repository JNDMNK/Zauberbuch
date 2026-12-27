import type { MonsterFeature, MonsterSize, MonsterStats } from './bestiary';
import type { DamageType } from './enums';
import { normalizeCr } from './encounterDifficulty';

/**
 * Rechenhilfe für eigene Monster. Die Richtwerte sind eigene, einfache Näherungsformeln (keine Tabelle aus einem
 * Regelbuch); der errechnete Herausforderungsgrad ist ein Anhaltspunkt und ersetzt nicht das Ausprobieren.
 */
export const CHALLENGE_RATINGS = ['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))];

export interface MonsterTargets {
  ac: number;
  hp: number;
  /** Schaden pro Runde */
  dpr: number;
  attack: number;
  dc: number;
}

const LOW: Record<string, [hp: number, dpr: number]> = { '0': [3, 1], '1/8': [9, 3], '1/4': [14, 5], '1/2': [22, 8] };
const crNumber = (cr: string) => (cr.includes('/') ? 1 / Number(cr.split('/')[1]) : Number(cr));

/** Richtwerte für einen Herausforderungsgrad (null bei unbekanntem Wert) */
export function monsterTargets(raw: string): MonsterTargets | null {
  const cr = normalizeCr(raw);
  if (!cr) return null;
  const n = crNumber(cr);
  const [hp, dpr] = LOW[cr] ?? [15 * (n + 1) + Math.max(0, n - 20) * 20, 5 * (n + 1)];
  return { ac: Math.min(22, 13 + Math.floor(n / 3)), hp, dpr, attack: Math.min(17, 4 + Math.floor(n / 2)), dc: Math.min(24, 12 + Math.floor(n / 2)) };
}

const TARGETS = CHALLENGE_RATINGS.map((cr) => monsterTargets(cr)!);

/** Stelle auf der HG-Leiter (0 = HG 0, 4 = HG 1 …) mit Zwischenwerten */
function position(value: number, key: 'hp' | 'dpr'): number {
  if (value <= TARGETS[0][key]) return 0;
  for (let i = 1; i < TARGETS.length; i++) {
    const [a, b] = [TARGETS[i - 1][key], TARGETS[i][key]];
    if (value <= b) return i - 1 + (value - a) / (b - a);
  }
  return TARGETS.length - 1;
}
const at = (pos: number) => TARGETS[Math.max(0, Math.min(TARGETS.length - 1, Math.round(pos)))];

// ---------------------------------------------------------------- Angaben aus den Texten lesen

const DICE_RE = /(\d{1,2})\s*[WwDd]\s*(\d{1,3})(?:\s*([+−–-])\s*(\d{1,3}))?/g;

/** Durchschnitt eines Würfelausdrucks („8W8 + 16“ → 52), abgerundet; null ohne Würfel */
export function averageDice(text: string): number | null {
  const m = new RegExp(DICE_RE.source).exec(text);
  if (!m) return null;
  const v = (Number(m[1]) * (Number(m[2]) + 1)) / 2 + (m[4] ? Number(m[4]) * (m[3] === '+' ? 1 : -1) : 0);
  return Math.max(1, Math.floor(v));
}

const SIZE_DIE: Record<MonsterSize, number> = { tiny: 4, small: 6, medium: 8, large: 10, huge: 12, gargantuan: 20 };

/** Trefferwürfel, deren Durchschnitt möglichst nah an den LP liegt (Würfel nach Größe, KON je Würfel) */
export function hitDiceFor(hp: number, size: MonsterSize | null, con: number | null, die = 'd'): { text: string; average: number } {
  const sides = SIZE_DIE[size ?? 'medium'];
  const mod = Math.floor(((con ?? 10) - 10) / 2);
  const per = Math.max(1, (sides + 1) / 2 + mod);
  const n = Math.max(1, Math.round(hp / per));
  const bonus = n * mod;
  const text = `${n}${die}${sides}${bonus ? ` ${bonus > 0 ? '+' : '−'} ${Math.abs(bonus)}` : ''}`;
  return { text, average: averageDice(text)! };
}

/** Schaden eines Textes im Durchschnitt; „oder“ (z. B. beidhändig) zählt nur einmal mit dem höheren Wert */
function textDamage(text: string): number {
  let best = 0;
  for (const part of text.split(/\s(?:oder|or)\s/i)) {
    let sum = 0;
    for (const m of part.matchAll(DICE_RE)) sum += averageDice(m[0]) ?? 0;
    best = Math.max(best, sum);
  }
  return best;
}

const COUNTS: Record<string, number> = { ein: 1, eine: 1, einen: 1, einmal: 1, one: 1, once: 1, zwei: 2, zweimal: 2, two: 2, twice: 2, drei: 3, dreimal: 3, three: 3, vier: 4, viermal: 4, four: 4, fünf: 5, five: 5, sechs: 6, six: 6 };
const COUNT_RE = new RegExp(`(?<![\\p{L}])(${Object.keys(COUNTS).sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}])`, 'giu');
const MULTI_RE = /mehrfachangriff|multiattack/i;
const LIMITED_RE = /aufladung|recharge|\d\s*[/×x]\s*(?:tag|day)/i;
const AREA_RE = /(?:jede kreatur|alle kreaturen|each creature|every creature|kegel|cone|linie|\bline\b|radius|würfel von|cube)/i;

/** Wortanfang zum Wiedererkennen („Klauen“ in „mit seinen Klauen“, „Bite“ in „its bite“) */
const stem = (name: string) => name.replace(/\(.*?\)/g, '').trim().toLocaleLowerCase('de').split(/\s+/)[0]?.slice(0, 5) ?? '';

function multiattackDamage(text: string, attacks: { stem: string; damage: number }[]): number {
  const best = Math.max(0, ...attacks.map((a) => a.damage));
  const marks = [...text.matchAll(COUNT_RE)];
  let named = 0;
  for (const [i, m] of marks.entries()) {
    const segment = text.slice(m.index! + m[0].length, marks[i + 1]?.index ?? text.length).toLocaleLowerCase('de');
    const hits = attacks.filter((a) => a.stem.length > 2 && segment.includes(a.stem));
    if (hits.length) named += COUNTS[m[1].toLocaleLowerCase('de')] * Math.max(...hits.map((a) => a.damage));
  }
  if (named) return named;
  return best * (marks.length ? COUNTS[marks[0][1].toLocaleLowerCase('de')] : 2);
}

export interface MonsterOffense {
  /** Schaden pro Runde, gemittelt über drei Runden */
  dpr: number;
  attack: number | null;
  dc: number | null;
}

/** Schaden pro Runde, Angriffsbonus und Rettungswurf-SG aus den Aktionen lesen */
export function monsterOffense(stats: Pick<MonsterStats, 'traits' | 'actions' | 'bonusActions' | 'legendaryActions'>, extra: { attack?: string; damageDice?: string | null } = {}): MonsterOffense {
  const regular: { stem: string; damage: number }[] = [];
  let special = 0;
  let multi: MonsterFeature | null = null;
  for (const a of stats.actions) {
    if (MULTI_RE.test(a.name)) {
      multi = a;
      continue;
    }
    const damage = textDamage(a.text);
    if (!damage) continue;
    const area = AREA_RE.test(a.text) ? 2 : 1;
    if (LIMITED_RE.test(`${a.name} ${a.text}`)) special = Math.max(special, damage * area);
    else regular.push({ stem: stem(a.name), damage: damage * area });
  }
  if (!stats.actions.length) {
    const damage = extra.damageDice ? (averageDice(extra.damageDice) ?? 0) : textDamage(extra.attack ?? '');
    if (damage) regular.push({ stem: '', damage });
  }
  const single = Math.max(0, ...regular.map((a) => a.damage));
  const normal = Math.max(single, multi ? multiattackDamage(multi.text, regular) : 0);
  const best = (list: MonsterFeature[]) => Math.max(0, ...list.map((f) => textDamage(f.text) || (regular.some((a) => a.stem.length > 2 && `${f.name} ${f.text}`.toLocaleLowerCase('de').includes(a.stem)) ? single : 0)));
  // begrenzte Fähigkeit (Aufladung, X/Tag) in einer von drei Runden; legendäre Aktionen: bis zu drei Angriffe
  const dpr = (special > normal ? (special + 2 * normal) / 3 : normal) + best(stats.bonusActions) + 3 * best(stats.legendaryActions);
  const all = [...stats.actions, ...stats.bonusActions, ...stats.legendaryActions, ...stats.traits].map((f) => f.text).concat(stats.actions.length ? [] : [extra.attack ?? '']).join('\n');
  const max = (re: RegExp) => {
    const list = [...all.matchAll(re)].map((m) => Number((m[1] ?? m[2]).replace(/\s/g, '').replace('−', '-')));
    return list.length ? Math.max(...list) : null;
  };
  return { dpr: Math.round(dpr), attack: max(/([+−-]\s?\d{1,2})\s+(?:zum\s+Treffen|auf\s+Treffer|to\s+hit)|(?:angriffswurf|attack\s+roll):\s*([+−-]\s?\d{1,2})/gi), dc: max(/\b(?:SG|DC)\s*(\d{1,2})/g) };
}

// ---------------------------------------------------------------- Herausforderungsgrad

const PHYSICAL = [/wucht|bludgeoning/i, /stich|piercing/i, /hieb|slashing/i];
const isPhysical = (text: string) => PHYSICAL.every((re) => re.test(text));
const count = (text: string) => text.split(/[,;]/).filter((x) => x.trim()).length;

export type RatingNote = 'resistances' | 'immunities' | 'vulnerable' | 'magicResistance' | 'regeneration' | 'packTactics';

export interface MonsterRating {
  /** errechneter Herausforderungsgrad: Mittel aus Verteidigung und Angriff */
  cr: string;
  defensive: string;
  offensive: string;
  /** im Ergebnis berücksichtigte Besonderheiten */
  notes: RatingNote[];
}

/** Herausforderungsgrad abschätzen (null ohne LP) */
export function rateMonster(input: { ac: number | null; hp: number | null; stats: MonsterStats; offense: MonsterOffense }): MonsterRating | null {
  const { ac, stats, offense } = input;
  if (!input.hp) return null;
  const notes: RatingNote[] = [];
  const traits = stats.traits.map((f) => `${f.name}\n${f.text}`).join('\n');
  let hp = input.hp;
  const regen = stats.traits.find((f) => /regeneration/i.test(f.name));
  const healed = regen ? Number(/(\d{1,3})/.exec(regen.text)?.[1] ?? 0) : 0;
  if (healed) {
    hp += healed * 3;
    notes.push('regeneration');
  }
  // ab HG 11 haben die meisten Gruppen magische Waffen: Resistenzen zählen weniger
  const late = position(hp, 'hp') >= 14;
  if (isPhysical(stats.immunities) || count(stats.immunities) >= 4) {
    hp *= late ? 1.5 : 2;
    notes.push('immunities');
  } else if (isPhysical(stats.resistances) || count(stats.resistances) >= 4) {
    hp *= late ? 1.25 : 1.5;
    notes.push('resistances');
  }
  if (isPhysical(stats.vulnerabilities)) {
    hp *= 0.5;
    notes.push('vulnerable');
  }
  let armor = ac;
  if (/magieresistenz|magic resistance/i.test(traits)) {
    if (armor !== null) armor += 2;
    notes.push('magicResistance');
  }
  let toHit = offense.attack;
  if (/rudeltaktik|pack tactics/i.test(traits)) {
    if (toHit !== null) toHit += 1;
    notes.push('packTactics');
  }
  // je Punkt RK bzw. Angriffsbonus über oder unter dem Richtwert rund 6 % mehr oder weniger
  const adjust = (value: number, key: 'hp' | 'dpr', diff: (t: MonsterTargets) => number) => {
    let pos = position(value, key);
    for (let i = 0; i < 3; i++) pos = position(value * Math.max(0.4, 1 + 0.06 * diff(at(pos))), key);
    return pos;
  };
  const def = adjust(hp, 'hp', (t) => (armor === null ? 0 : armor - t.ac));
  const off = adjust(offense.dpr, 'dpr', (t) => {
    const d = [toHit === null ? null : toHit - t.attack, offense.dc === null ? null : offense.dc - t.dc].filter((x) => x !== null);
    return d.length ? Math.max(...d) : 0;
  });
  const name = (pos: number) => CHALLENGE_RATINGS[Math.max(0, Math.min(CHALLENGE_RATINGS.length - 1, Math.round(pos)))];
  return { cr: name((def + off) / 2), defensive: name(def), offensive: name(off), notes };
}

// ---------------------------------------------------------------- Textbausteine

export interface AttackDraft {
  name: string;
  kind: 'melee' | 'ranged';
  bonus: number;
  /** Reichweite (Nahkampf) bzw. Schussweite in Fuß */
  reach: number;
  longRange?: number | null;
  dice: string;
  type: DamageType;
}

const DE_ADJECTIVE: Partial<Record<DamageType, string>> = { necrotic: 'nekrotischer Schaden', psychic: 'psychischer Schaden', radiant: 'gleißender Schaden' };

/** Aktionstext wie im Werteblock; Angriff und Schaden sind dadurch in der Kampfhilfe anklickbar */
export function attackText(a: AttackDraft, locale: 'de' | 'en', damageName: string): string {
  const en = locale === 'en';
  const m = (ft: number) => (en ? `${ft}` : String(ft * 0.3).replace('.', ',').replace(/(,\d)\d+$/, '$1'));
  const unit = en ? 'ft.' : 'm';
  const range = a.kind === 'melee' ? `${en ? 'reach' : 'Reichweite'} ${m(a.reach)} ${unit}` : `${en ? 'range' : 'Reichweite'} ${m(a.reach)}${a.longRange ? `/${m(a.longRange)}` : ''} ${unit}`;
  const dice = a.dice.replace(/\s*[wd]\s*(?=\d)/i, en ? 'd' : 'W').replace(/\s*([+−-])\s*/g, ' $1 ');
  const avg = averageDice(a.dice);
  const hit = avg === null ? dice : `${avg} (${dice})`;
  const bonus = `${a.bonus < 0 ? '−' : '+'}${Math.abs(a.bonus)}`;
  return en
    ? `${a.kind === 'melee' ? 'Melee' : 'Ranged'} Attack: ${bonus} to hit, ${range}, one target. Hit: ${hit} ${damageName.toLowerCase()} damage.`
    : `${a.kind === 'melee' ? 'Nahkampfangriff' : 'Fernkampfangriff'}: ${bonus} zum Treffen, ${range}, ein Ziel. Treffer: ${hit} ${DE_ADJECTIVE[a.type] ?? `${damageName}schaden`}.`;
}

/** Würfelausdruck für einen gewünschten Durchschnittsschaden (eine Würfelsorte + Bonus) */
export function diceForDamage(damage: number, modifier: number, sides = 8): string {
  const n = Math.max(1, Math.min(20, Math.round((damage - modifier) / ((sides + 1) / 2))));
  return `${n}d${sides}${modifier ? `${modifier > 0 ? '+' : '-'}${Math.abs(modifier)}` : ''}`;
}

/** Häufige Merkmale, frei formuliert nach dem SRD 5.1 (CC BY 4.0) */
export const TRAIT_PRESETS: { key: string; de: MonsterFeature; en: MonsterFeature }[] = [
  { key: 'pack', de: { name: 'Rudeltaktik', text: 'Vorteil auf Angriffswürfe gegen ein Ziel, wenn sich ein kampffähiger Verbündeter innerhalb von 1,5 m um das Ziel befindet.' }, en: { name: 'Pack Tactics', text: 'Advantage on attack rolls against a target if an ally that is able to fight is within 5 ft. of it.' } },
  { key: 'magicres', de: { name: 'Magieresistenz', text: 'Vorteil auf Rettungswürfe gegen Zauber und andere magische Effekte.' }, en: { name: 'Magic Resistance', text: 'Advantage on saving throws against spells and other magical effects.' } },
  { key: 'senses', de: { name: 'Scharfe Sinne', text: 'Vorteil auf Würfe auf Weisheit (Wahrnehmung), die auf Gehör oder Geruch beruhen.' }, en: { name: 'Keen Senses', text: 'Advantage on Wisdom (Perception) checks that rely on hearing or smell.' } },
  { key: 'regen', de: { name: 'Regeneration', text: 'Erhält zu Beginn des eigenen Zuges 10 Trefferpunkte zurück, solange mindestens 1 Trefferpunkt übrig ist. Feuer- oder Säureschaden unterbricht das bis zum Ende des nächsten Zuges.' }, en: { name: 'Regeneration', text: 'Regains 10 hit points at the start of its turn if it has at least 1 hit point. Fire or acid damage stops this until the end of its next turn.' } },
  { key: 'legres', de: { name: 'Legendäre Resistenz (3/Tag)', text: 'Kann einen misslungenen Rettungswurf stattdessen bestehen.' }, en: { name: 'Legendary Resistance (3/Day)', text: 'Can choose to succeed on a failed saving throw instead.' } },
  { key: 'spider', de: { name: 'Spinnenklettern', text: 'Klettert ohne Attributswurf an schwierigen Flächen, auch kopfüber an Decken.' }, en: { name: 'Spider Climb', text: 'Climbs difficult surfaces, including ceilings, without an ability check.' } },
  { key: 'amphibious', de: { name: 'Amphibisch', text: 'Atmet Luft und Wasser.' }, en: { name: 'Amphibious', text: 'Breathes air and water.' } },
  { key: 'sun', de: { name: 'Empfindlich gegenüber Sonnenlicht', text: 'Nachteil auf Angriffswürfe sowie auf Würfe auf Weisheit (Wahrnehmung), die auf Sicht beruhen, solange Sonnenlicht im Spiel ist.' }, en: { name: 'Sunlight Sensitivity', text: 'Disadvantage on attack rolls and on Wisdom (Perception) checks that rely on sight while in sunlight.' } },
  { key: 'undead', de: { name: 'Zähigkeit der Untoten', text: 'Sinkt es durch Schaden auf 0 Trefferpunkte, macht es einen Konstitutionsrettungswurf (SG 5 + erlittener Schaden), außer bei gleißendem Schaden oder kritischem Treffer. Bei Erfolg behält es 1 Trefferpunkt.' }, en: { name: 'Undead Fortitude', text: 'If damage reduces it to 0 hit points, it makes a Constitution save (5 + the damage taken) unless the damage is radiant or from a critical hit. On a success it drops to 1 hit point instead.' } },
  { key: 'flyby', de: { name: 'Vorbeiflug', text: 'Löst keine Gelegenheitsangriffe aus, wenn es aus der Reichweite eines Gegners fliegt.' }, en: { name: 'Flyby', text: 'Does not provoke opportunity attacks when it flies out of an enemy’s reach.' } },
  { key: 'false', de: { name: 'Falsches Erscheinungsbild', text: 'Ist reglos nicht von einem gewöhnlichen Gegenstand seiner Art zu unterscheiden.' }, en: { name: 'False Appearance', text: 'While motionless, it cannot be told apart from an ordinary object of its kind.' } },
];
