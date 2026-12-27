import { MAX_MONSTER_DESCRIPTION, MONSTER_ABILITIES, monsterStatsSchema, type MonsterAbility, type MonsterFeature, type MonsterSize, type MonsterStats, type MonsterStatsInput } from './bestiary';
import { normalizeCr } from './encounterDifficulty';

/**
 * Werteblock als Text (Buch, PDF, Webseite, Markdown) in die Felder des Monster-Formulars zerlegen.
 * Deutsch und Englisch, Regeln 2014 („Rüstungsklasse 15 (Lederrüstung)“) und 2024 („RK 15 Initiative +2 (12)“).
 * Reine Mustererkennung: Was in kein Feld passt, landet in `description` oder `unread`, nichts verschwindet still.
 */
export const MAX_STATBLOCK_TEXT = 40000;

type TextField = 'speed' | 'saves' | 'skills' | 'vulnerabilities' | 'resistances' | 'immunities' | 'conditionImmunities' | 'senses' | 'languages' | 'habitat' | 'tags' | 'source';
type FeatureField = 'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions';
type Label = TextField | 'ac' | 'hp' | 'initiative' | 'cr' | 'proficiency' | 'gear';
/** „extra“: Hort- und mythische Aktionen, für die es kein eigenes Feld gibt */
type Section = FeatureField | 'extra';

/** Felder, die ein üblicher Werteblock immer hat; fehlt eines, weist die Oberfläche darauf hin */
export const STATBLOCK_CORE = ['name', 'size', 'type', 'alignment', 'ac', 'hp', 'speed', 'abilities', 'cr', 'actions'] as const;
export type StatBlockField = keyof MonsterStats | 'name' | 'ac' | 'hp' | 'description';

export interface ParsedStatBlock {
  name: string;
  ac: number | null;
  hp: number | null;
  /** Angaben ohne eigenes Feld (Ausrüstung, abweichende Initiative, Hortaktionen) als Markdown */
  description: string;
  stats: MonsterStats;
  /** gefüllte Felder */
  found: StatBlockField[];
  /** übliche Felder, die im Text fehlen */
  missing: (typeof STATBLOCK_CORE)[number][];
  /** Zeilen, die nicht zugeordnet werden konnten */
  unread: string[];
}

// ---------------------------------------------------------------- Wörter

/** Bezeichnungen im Kopf; Abkürzungen nur in Großbuchstaben, damit sie nicht mitten im Text greifen */
const LABELS: [Label, string][] = [
  ['ac', 'Rüstungsklasse|Armou?r Class|RK|AC'],
  ['initiative', 'Initiative'],
  ['hp', 'Trefferpunkte|Lebenspunkte|Hit Points|TP|LP|HP'],
  ['speed', 'Bewegungsrate|Geschwindigkeit|Speed'],
  ['saves', 'Rettungswürfe|Saving Throws'],
  ['skills', 'Fertigkeiten|Skills'],
  ['vulnerabilities', '(?:Schadensa|A)nfälligkeit(?:en)?|(?:Schadensv|V)erwundbarkeit(?:en)?|(?:Damage )?Vulnerabilit(?:ies|y)'],
  ['conditionImmunities', 'Zustandsimmunität(?:en)?|Condition Immunit(?:ies|y)'],
  ['resistances', '(?:Schadensr|R)esistenz(?:en)?|Schadenswiderstände|(?:Damage )?Resistances?'],
  ['immunities', '(?:Schadensi|I)mmunität(?:en)?|(?:Damage )?Immunit(?:ies|y)'],
  ['senses', 'Sinne|Senses'],
  ['languages', 'Sprachen?|Languages?'],
  ['cr', 'Herausforderungsgrad|Herausforderung|Challenge(?: Rating)?|HG|CR'],
  ['proficiency', 'Übungsbonus|Proficiency Bonus|ÜB|PB'],
  ['gear', 'Ausrüstung|Gear'],
  ['habitat', 'Lebensraum|Umgebung|Habitat|Environment'],
  ['tags', 'Tags?|Monster Tags'],
  ['source', 'Quelle|Source'],
];
const ALL_LABELS = LABELS.map(([, re]) => re).join('|');
const LABEL_RES = LABELS.map(([key, re]) => [key, new RegExp(`^(?:${re})(?=[\\s:.]|$)[\\s:.]*`)] as const);
/** nur mit Doppelpunkt eindeutig: diese Wörter beginnen sonst auch gewöhnliche Sätze */
const COLON_ONLY = new Set<Label>(['habitat', 'tags', 'source']);

const SECTIONS: [Section, RegExp][] = [
  ['legendaryActions', /^(?:legendäreaktion(?:en)?|legendaryactions?)$/],
  ['extra', /^(?:hortaktionen|hort-?effekte|regionaleeffekte|mythischeaktionen|lairactions|regionaleffects|mythicactions)$/],
  ['bonusActions', /^(?:bonus-?aktion(?:en)?|bonusactions?)$/],
  ['reactions', /^(?:reaktion(?:en)?|reactions?)$/],
  ['actions', /^(?:aktion(?:en)?|actions?)$/],
  ['traits', /^(?:merkmale|eigenschaften|besondereeigenschaften|besonderefähigkeiten|traits|specialtraits|specialabilities)$/],
];
const SECTION_NAMES = 'Legendäre Aktionen|Legendary Actions|Mythische Aktionen|Mythic Actions|Hortaktionen|Lair Actions|Bonusaktionen|Bonus Actions|Reaktionen|Reactions|Aktionen|Actions|Merkmale|Traits';
const SECTION_WORDS = `${SECTION_NAMES}|${SECTION_NAMES.toLocaleUpperCase('de')}`;

const SIZES: [MonsterSize, string][] = [
  ['tiny', 'winzig|tiny'],
  ['small', 'klein|small'],
  ['medium', 'mittelgroß|mittelgross|mittel|medium'],
  ['large', 'groß|gross|large'],
  ['huge', 'riesig|huge'],
  ['gargantuan', 'gigantisch|gargantuan'],
];
const SIZE = `(?:${SIZES.map(([, s]) => s).join('|')})(?:e[rsnm]?)?`;
/** „Kleiner Humanoide …“, „Medium or Small Humanoid …“ */
const TYPE_LINE = new RegExp(`^(${SIZE})(?:\\s*(?:/|,?\\s+(?:oder|or|bis|to)\\s+)\\s*${SIZE})*(?:\\s*,\\s*|\\s+)(?=\\p{L})(.+)$`, 'iu');

const ABILITY_WORDS: [MonsterAbility, string][] = [
  ['str', 'STR|STÄ|Stärke|Strength'],
  ['dex', 'GES|DEX|Geschicklichkeit|Dexterity'],
  ['con', 'KON|CON|Konstitution|Constitution'],
  ['int', 'INT|Intelligenz|Intelligence'],
  ['wis', 'WEI|WIS|Weisheit|Wisdom'],
  ['cha', 'CHA|Charisma'],
];
const ABILITY = `(?:${ABILITY_WORDS.map(([, w]) => w).join('|')})`;
/** Zeile der Attributstabelle: Attribut, danach Ende, eine Zahl ohne Vorzeichen oder das nächste Attribut */
const ABILITY_LINE = new RegExp(`^${ABILITY}\\.?(?:$|\\s*:?\\s*\\d|\\s+${ABILITY}\\b)`, 'iu');
const MOD_LINE = /^(?:(?:mod(?:\.|ifikator|ifier)?|save|rw|rettungswurf)\s*)+$/i;

const CONDITION = /^(?:und |and )?(?:charmed|exhaustion|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious|blinded|deafened|bezaubert|erschöpf|verängstigt|gepackt|ergriffen|kampfunfähig|handlungsunfähig|unsichtbar|gelähmt|versteinert|vergiftet|liegend|umgestoßen|festgesetzt|betäubt|bewusstlos|geblendet|blind$|taub$|ertaubt)/i;

/** Satzanfänge, die wie der Name einer Fähigkeit aussehen, aber zum laufenden Text gehören */
const NOT_A_NAME = /^(?:treffer|verfehlt|hit|miss|(?:erster |zweiter )?(?:miss)?erfolg|fehlschlag|(?:first |second )?failure|success|auslöser|trigger|reaktion|response|(?:nah|fern)kampf|melee|ranged|zaubertricks?|cantrips?|nach belieben|beliebig oft|at will|hinweis|note)(?![\p{L}])/iu;
const VERB = /(?<![\p{L}])(?:kann|können|ist|sind|hat|haben|wird|werden|führt|macht|muss|müssen|erhält|verfügt|nutzt|wirkt|besitzt|erleidet|beginnt|verursacht|bewegt|can|is|are|has|have|makes?|takes?|must|gains?|regains?|uses?|deals?|moves?|casts?)(?![\p{L}])/iu;
const SMALL_WORD = /^(?:of|the|and|in|into|to|with|without|a|an|or|for|from|on|by|at|as|vs\.?)$/;
const ATTACK_START = /^(?:Nah|Fern|Melee|Ranged)/;

// ---------------------------------------------------------------- Zeilen

interface Line {
  text: string;
  /** Name der Fähigkeit laut Auszeichnung (fett oder Überschrift) */
  name?: string;
  /** davor steht eine Leerzeile */
  gap: boolean;
}

const plain = (s: string) =>
  s
    .replace(/!?\[\[(?:[^[\]|]{0,200}\|)?([^[\]]{0,200})\]\]/g, '$1')
    .replace(/\[([^[\]]{0,200})\]\([^()]{0,500}\)/g, '$1')
    .replace(/<[^>]{1,80}>/g, ' ')
    .replace(/\*+|(?<!\w)_+|_+(?!\w)|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function toLines(raw: string): Line[] {
  const out: Line[] = [];
  let gap = false;
  const text = raw
    .slice(0, MAX_STATBLOCK_TEXT)
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, '')
    .replace(/[\u00a0\u2000-\u200a\u202f\t]/g, ' ')
    .replace(/[\u2212\u2010\u2011]/g, '-')
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl');
  for (const src of text.split('\n')) {
    // Zitatzeichen, Aufzählungspunkte, Zeilenumbruch „\“, Tabellenstriche
    let s = src.replace(/^[\s>]+/, '').replace(/\\\s*$/, '').replace(/^[-*+•]\s+(?=\S)/, '').trim();
    if (/^[-_=*|:\s]*$/.test(s)) {
      gap ||= out.length > 0;
      continue;
    }
    if (s.startsWith('|')) s = s.replace(/\|/g, ' ').trim();
    const head = /^#{1,6}\s+(.+?)\s*#*$/.exec(s);
    const bold = /^(?:\*{2,3}|_{2,3})([^*_]+)(?:\*{2,3}|_{2,3})/.exec(s);
    const name = plain(head?.[1] ?? bold?.[1] ?? '').replace(/\s*[.:]+$/, '');
    const clean = plain(head?.[1] ?? s).replace(/\s*::\s*/, ': ');
    if (clean) out.push({ text: clean, gap, ...(name ? { name } : {}) });
    gap = false;
  }
  return out;
}

const labelOf = (text: string): { key: Label; rest: string } | null => {
  for (const [key, re] of LABEL_RES) {
    const m = re.exec(text);
    if (m && (!COLON_ONLY.has(key) || m[0].includes(':'))) return { key, rest: text.slice(m[0].length).trim() };
  }
  return null;
};
const sectionOf = (text: string): Section | null => {
  if (text.length > 40) return null;
  // Kapitälchen aus PDFs: „A KTIONEN“
  const s = text.replace(/[\s:.]+/g, '').toLocaleLowerCase('de');
  return SECTIONS.find(([, re]) => re.test(s))?.[0] ?? null;
};

/** Name am Zeilenanfang („Biss. Nahkampfangriff …“); null, wenn die Zeile normaler Text ist */
function featureStart(line: Line): MonsterFeature | null {
  const { text } = line;
  if (line.name && text.startsWith(line.name) && !NOT_A_NAME.test(line.name)) {
    return { name: line.name, text: text.slice(line.name.length).replace(/^\s*[.:]+\s*/, '').trim() };
  }
  const m = /^(\p{Lu}[^.:!?()]{1,60}?(?:\s*\([^)]{1,60}\))?)([.:])(?:\s+(.*))?$/u.exec(text);
  if (!m) return null;
  const [, name, sep, rest = ''] = m;
  if (sep === ':' && !ATTACK_START.test(rest)) return null;
  const words = name.replace(/\(.*$/, '').trim();
  if (NOT_A_NAME.test(words) || VERB.test(words) || words.includes(',') || words.split(' ').length > 7) return null;
  return { name: name.trim(), text: rest.trim() };
}
/** Englische Namen schreiben jedes Wort groß; Sätze nicht */
const titleCase = (name: string) => name.replace(/\(.*$/, '').trim().split(/\s+/).every((w) => SMALL_WORD.test(w) || !/^\p{Ll}/u.test(w));

const ENDS_SENTENCE = /[.!?:)“”"»]$/;
const join = (a: string, b: string) => (!a ? b : /\p{L}-$/u.test(a) && /^\p{Ll}/u.test(b) && !/^(?:und|oder|and|or)\s/.test(b) ? a.slice(0, -1) + b : `${a} ${b}`);

// ---------------------------------------------------------------- alles in einer Zeile

/** Text ohne Zeilenumbrüche wieder in Zeilen teilen: erst die Kopfangaben, dann Abschnitte und Fähigkeiten */
function splitFlat(line: Line): Line[] {
  const { text } = line;
  const at = new Map<Label, number>();
  const re = new RegExp(`(?<![\\p{L}-])(?:${ALL_LABELS})(?=[\\s:])`, 'gu');
  const cuts: number[] = [];
  for (const m of text.matchAll(re)) {
    const l = labelOf(text.slice(m.index));
    if (!l || at.has(l.key) || (l.key !== 'ac' && !at.has('ac') && l.key !== 'hp')) continue;
    if (at.has('cr') && l.key !== 'proficiency') continue;
    at.set(l.key, m.index);
    cuts.push(m.index);
  }
  if (!at.has('ac') || !at.has('hp') || cuts.length < 3) return [line];
  const abilities = new RegExp(`(?<![\\p{L}])(?:STR|STÄ|Str|Stä|Stärke|Strength)\\s+(?=\\d|(?:GES|DEX|Ges|Dex)\\b)`, 'u').exec(text);
  if (abilities) cuts.push(abilities.index);
  const type = new RegExp(`\\s${SIZE}\\s+\\p{L}`, 'iu').exec(text.slice(0, at.get('ac')));
  if (type) cuts.push(type.index + 1);
  cuts.sort((a, b) => a - b);
  let parts = [0, ...cuts.filter((c) => c > 0)].map((c, i, all) => text.slice(c, all[i + 1]).trim());
  // nach dem letzten Kopfwert beginnt der Fließtext
  const tail = parts.pop()!;
  const cr = /^(?:\D{0,24}?)(?:\d+\/\d|\d+|[½¼⅛])(?:\s*\([^)]*\))?/.exec(tail);
  const bodyAt = at.has('cr') && cr ? cr[0].length : tail.length;
  parts.push(tail.slice(0, bodyAt));
  const body = tail
    .slice(bodyAt)
    .replace(new RegExp(`(^|[.!?)])\\s*(${SECTION_WORDS})\\s+(?=\\p{Lu})`, 'gu'), '$1\n$2\n')
    // nach einer Zauberliste ohne Punkt: nur, wenn gleich ein Name folgt
    .replace(new RegExp(` (${SECTION_WORDS}) (?=\\p{Lu}[^.:!?\n]{1,60}\\. )`, 'gu'), '\n$1\n')
    .split('\n');
  const starts = 'Melee|Ranged|Nahkampf|Fernkampf|The|If|When|While|As|Each|Once|Any|Der|Die|Das|Wenn|Solange|Ein|Eine|Jede|Jeder|Vorteil|Advantage';
  for (const b of body) parts = parts.concat(b.replace(new RegExp(`(?<=[.!?)])\\s+(?=\\p{Lu}[^.:!?()]{1,60}(?:\\([^)]{1,60}\\))?\\.\\s+(?:${starts}))`, 'gu'), '\n').split('\n'));
  return parts.map((p) => p.trim()).filter(Boolean).map((p, i) => ({ text: p, gap: i === 0 && line.gap }));
}

// ---------------------------------------------------------------- Werte

function readAbilities(text: string): { scores: MonsterStats['abilities']; saves: string } {
  const scores: MonsterStats['abilities'] = { str: null, dex: null, con: null, int: null, wis: null, cha: null };
  const NUM = /(?<![\d+\-(–]\s?)(?<!\d)\d{1,2}(?!\d)/g;
  const marks = ABILITY_WORDS.map(([key, w]) => {
    const m = new RegExp(`(?<![\\p{L}])(${w})(?![\\p{L}])`, 'iu').exec(text);
    return { key, at: m?.index ?? -1, end: m ? m.index + m[0].length : 0, word: m?.[1] ?? '' };
  }).filter((m) => m.at >= 0);
  marks.sort((a, b) => a.at - b.at);
  const saves: string[] = [];
  const valid = (n: number) => (n >= 1 && n <= 30 ? n : null);
  const between = marks.length > 1 && /\d/.test(text.slice(marks[0].end, marks[1].at));
  if (between) {
    marks.forEach((m, i) => {
      const part = text.slice(m.end, marks[i + 1]?.at);
      const score = part.match(NUM)?.[0];
      if (!score) return;
      scores[m.key] = valid(Number(score));
      // 2024: „Ges 9 -1 +4“ = Wert, Modifikator, Rettungswurf
      const signed = [...part.matchAll(/[+-]\s?\d{1,2}/g)].map((x) => x[0].replace(/\s/g, ''));
      if (signed.length === 2 && Number(signed[0]) !== Number(signed[1])) saves.push(`${m.word} ${signed[1]}`);
    });
  } else {
    const nums = text.slice(marks.at(-1)?.end ?? 0).match(NUM) ?? [];
    if (nums.length >= marks.length) marks.forEach((m, i) => (scores[m.key] = valid(Number(nums[i]))));
  }
  return { scores, saves: saves.join(', ') };
}

function readType(text: string): { size: MonsterSize; type: string; alignment: string } | null {
  const m = TYPE_LINE.exec(text);
  if (!m) return null;
  const word = m[1].toLocaleLowerCase('de');
  const size = SIZES.find(([, s]) => new RegExp(`^(?:${s})(?:e[rsnm]?)?$`).test(word))![0];
  let depth = 0;
  const cut = [...m[2]].findIndex((c) => {
    if (c === '(') depth++;
    if (c === ')') depth--;
    return c === ',' && depth <= 0;
  });
  const chars = [...m[2]];
  return cut < 0 ? { size, type: m[2].trim(), alignment: '' } : { size, type: chars.slice(0, cut).join('').trim(), alignment: chars.slice(cut + 1).join('').trim() };
}

/** „14 (natürliche Rüstung)“ → Zahl und Klammer */
function numberAndNote(text: string): { value: number | null; note: string } {
  const m = /^(\d{1,4})\s*(?:\(([^)]*)\)?)?\s*(.*)$/.exec(text);
  if (!m) return { value: null, note: '' };
  return { value: Number(m[1]), note: [m[2], m[3]].map((x) => x?.trim()).filter(Boolean).join(', ') };
}

/** 2024 stehen Schadens- und Zustandsimmunitäten in einer Zeile: „Gift; Bezaubert, Erschöpft“ */
function splitImmunities(text: string): { damage: string; conditions: string } {
  const damage: string[] = [];
  const conditions: string[] = [];
  for (const part of text.split(';').map((p) => p.trim()).filter(Boolean)) {
    (part.split(',').every((x) => CONDITION.test(x.trim())) ? conditions : damage).push(part);
  }
  return { damage: damage.join('; '), conditions: conditions.join(', ') };
}

const MAX_FEATURE_TEXT = 3000;
/** Überlange Texte auf mehrere Einträge verteilen, statt sie abzuschneiden */
function fitFeature(f: MonsterFeature): MonsterFeature[] {
  let name = f.name;
  let text = f.text.trim();
  if (name.length > 100) {
    text = `${name}. ${text}`;
    name = '';
  }
  const out: MonsterFeature[] = [];
  while (text.length > MAX_FEATURE_TEXT) {
    const cut = Math.max(text.lastIndexOf('\n\n', MAX_FEATURE_TEXT), text.lastIndexOf('. ', MAX_FEATURE_TEXT - 1) + 1);
    const at = cut > 0 ? cut : MAX_FEATURE_TEXT;
    out.push({ name, text: text.slice(0, at).trim() });
    text = text.slice(at).trim();
    name = '';
  }
  out.push({ name, text });
  return out;
}

const signedNumber = (text: string) => {
  const m = /[+-]?\s?\d{1,2}/.exec(text);
  return m ? Number(m[0].replace(/\s/g, '')) : null;
};
const tidyName = (s: string) => {
  const name = s.replace(/\s*[.:]$/, '').trim();
  const lower = name.toLocaleLowerCase('de');
  return name !== lower && name === name.toLocaleUpperCase('de') ? lower.replace(/(^|[\s\-(])(\p{L})/gu, (_m, a: string, b: string) => a + b.toLocaleUpperCase('de')) : name;
};

// ---------------------------------------------------------------- Zerlegen

/** Text → Formularfelder; null, wenn nichts nach einem Werteblock aussieht (weder RK noch LP noch Attribute) */
export function parseStatBlock(raw: string): ParsedStatBlock | null {
  const lines = toLines(raw).flatMap((l) => (l.text.length > 150 ? splitFlat(l) : [l]));
  // „RK 17 Initiative +7 (17)“ und „Challenge 5 (1,800 XP) Proficiency Bonus +3“ stehen in einer Zeile
  const inline = /\s+(?=(?:Initiative|Proficiency Bonus|Übungsbonus|PB|ÜB|HP|TP|Hit Points|Trefferpunkte|Speed|Bewegungsrate)\s*:?\s*[+\d-])/g;
  const values = new Map<Label, string>();
  const features: Record<Section, MonsterFeature[]> = { traits: [], actions: [], bonusActions: [], reactions: [], legendaryActions: [], extra: [] };
  const unread: string[] = [];
  const head: string[] = [];
  let abilityText = '';
  let section: Section | null = null;
  let label: Label | 'abilities' | null = null;
  let feature: MonsterFeature | null = null;
  let inHeader = false;
  let previous = '';
  const english = /\b(?:Armou?r Class|Hit Points|AC|HP|Speed|Actions|Challenge|CR)\b/.test(raw) && !/(?:Rüstungsklasse|Trefferpunkte|Bewegungsrate|\bRK\b)/.test(raw);

  const queue: Line[] = lines.flatMap((l): Line[] => {
    const first = labelOf(l.text);
    if (!first || !/^(?:ac|hp|cr|initiative)$/.test(first.key)) return [l];
    return l.text.split(inline).map((text, i) => (i === 0 ? { ...l, text } : { text, gap: false }));
  });

  for (const line of queue) {
    const { text } = line;
    const fresh = line.gap || ENDS_SENTENCE.test(previous);
    previous = text;

    const nextSection = sectionOf(text);
    if (nextSection && (inHeader || section)) {
      section = nextSection;
      label = null;
      feature = null;
      if (nextSection === 'extra') features.extra.push((feature = { name: text.replace(/[.:]+$/, ''), text: '' }));
      continue;
    }

    // Kopfangaben: bis zum ersten Abschnitt; Lebensraum und Co. auch am Ende
    const l = labelOf(text);
    if (l && !values.has(l.key)) {
      const meta = COLON_ONLY.has(l.key) || (l.key === 'gear' && /^\S+:/.test(text));
      const lateCr = l.key === 'cr' && /^(?:\d|½|¼|⅛)/.test(l.rest);
      const core = l.key === 'ac' || l.key === 'hp';
      // der erste echte Kopfwert ist RK oder LP mit Zahl (die Überschrift kann „Speed Demon“ heißen)
      const allowed = section ? meta || lateCr : inHeader ? !feature || fresh : core && (/^\d/.test(l.rest) || !l.rest);
      if (allowed) {
        inHeader = true;
        values.set(l.key, l.rest);
        label = l.key;
        feature = null;
        continue;
      }
    }
    if (!inHeader) {
      if (ABILITY_LINE.test(text) && text.length < 200) inHeader = true;
      else {
        head.push(text);
        continue;
      }
    }
    if (!section && !feature && (MOD_LINE.test(text) || (ABILITY_LINE.test(text) && (label === 'abilities' || !abilityText)))) {
      abilityText += ` ${text}`;
      label = 'abilities';
      continue;
    }
    if (label === 'abilities' && /^[\d\s()+\-–.]+$/.test(text)) {
      abilityText += ` ${text}`;
      continue;
    }

    // Name einer Fähigkeit: nur am Beginn eines Absatzes, nicht mitten in einem umbrochenen Satz
    const start = featureStart(line);
    const complete = label ? label === 'abilities' || !/[,;]$/.test(values.get(label) ?? '') : true;
    if (start && (line.name || ((feature ? fresh : complete) && (!english || titleCase(start.name))))) {
      feature = start;
      label = null;
      features[section ?? 'traits'].push(feature);
      continue;
    }
    if (feature) {
      // Zauberlisten („1/Tag: …“, „1. Grad (4 Plätze): …“) und neue Absätze bleiben getrennt
      const paragraph = feature.text && (line.gap || (ENDS_SENTENCE.test(feature.text) && /^\p{Lu}/u.test(text)) || /^(?:\d+\s*\/|\d+\.\s*(?:Grad|bis)|\d(?:st|nd|rd|th)\b|At will|Cantrips|Zaubertricks|Nach Belieben|Beliebig oft)/i.test(text));
      feature.text = paragraph ? `${feature.text}\n\n${text}` : join(feature.text, text);
      continue;
    }
    if (section) {
      // Einleitung ohne Namen, z. B. „Der Drache kann drei legendäre Aktionen ausführen …“
      features[section].push((feature = { name: '', text }));
      continue;
    }
    if (label && label !== 'abilities') {
      const value = values.get(label)!;
      // Angabe über mehrere Zeilen: leerer Wert, offenes Komma/Klammer oder klein weitergeschrieben
      const open = !value || /[,;(]$/.test(value) || (value.match(/\(/g)?.length ?? 0) > (value.match(/\)/g)?.length ?? 0) || /^[\p{Ll}(]/u.test(text) || (!line.gap && /,/.test(text) && text.length < 90);
      if (open) {
        values.set(label, join(value, text));
        continue;
      }
    }
    unread.push(text);
  }

  const abilities = readAbilities(abilityText);
  const hasAbilities = MONSTER_ABILITIES.some((a) => abilities.scores[a] !== null);
  if (!values.has('ac') && !values.has('hp') && !hasAbilities) return null;

  // Kopf: Name steht direkt über „Kleiner Humanoide, neutral böse“
  const typeAt = head.findIndex((h) => /[,)]|\s/.test(h) && TYPE_LINE.test(h) && (h.includes(',') || head.length > 1));
  let typeText = typeAt >= 0 ? head[typeAt] : '';
  let typeEnd = typeAt;
  while (typeAt >= 0 && typeEnd + 1 < head.length && (/,$/.test(typeText) || (typeText.match(/\(/g)?.length ?? 0) > (typeText.match(/\)/g)?.length ?? 0))) typeText = join(typeText, head[++typeEnd]);
  const type = readType(typeText);
  const nameAt = type ? typeAt - 1 : 0;
  const name = tidyName(head[nameAt] ?? '');
  unread.unshift(...head.filter((_, i) => i !== nameAt && !(type && i >= typeAt && i <= typeEnd)));

  const value = (k: Label) => {
    const v = (values.get(k) ?? '').replace(/\s+/g, ' ').trim();
    return /^[-–—]+$/.test(v) ? '' : v;
  };
  const ac = numberAndNote(value('ac'));
  const hp = numberAndNote(value('hp'));
  const immunities = splitImmunities(value('immunities'));
  const crRaw = value('cr').replace('½', '1/2').replace('¼', '1/4').replace('⅛', '1/8');
  const list = (k: FeatureField) => features[k].filter((f) => f.name || f.text).flatMap(fitFeature);
  const input = {
    size: type?.size ?? null,
    type: type?.type ?? '',
    alignment: type?.alignment ?? '',
    acNote: ac.note,
    hitDice: hp.note,
    speed: value('speed'),
    abilities: abilities.scores,
    saves: value('saves') || abilities.saves,
    skills: value('skills'),
    vulnerabilities: value('vulnerabilities'),
    resistances: value('resistances'),
    immunities: immunities.damage,
    conditionImmunities: value('conditionImmunities') || immunities.conditions,
    senses: value('senses'),
    languages: value('languages'),
    cr: normalizeCr(crRaw) ?? '',
    traits: list('traits'),
    actions: list('actions'),
    bonusActions: list('bonusActions'),
    reactions: list('reactions'),
    legendaryActions: list('legendaryActions'),
    habitat: value('habitat'),
    tags: value('tags'),
    source: value('source'),
  } satisfies MonsterStatsInput;
  // zu lange Angaben kürzen (das Schema würde sie ganz verwerfen) und vollständig unter „nicht zugeordnet“ zeigen
  const LIMITS: Partial<Record<keyof MonsterStats, number>> = { type: 80, alignment: 60, acNote: 100, hitDice: 40, speed: 150, habitat: 200, tags: 200, source: 100 };
  for (const [k, v] of Object.entries(input) as [keyof MonsterStats, unknown][]) {
    const max = LIMITS[k] ?? 300;
    if (typeof v !== 'string' || v.length <= max) continue;
    unread.push(v);
    (input as Record<string, unknown>)[k] = v.slice(0, max).trim();
  }
  for (const k of ['traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions'] as const) {
    for (const f of input[k].splice(40)) unread.push(`${f.name}. ${f.text}`);
  }
  const stats = monsterStatsSchema.parse(input);

  // ohne eigenes Feld: in die Beschreibung
  const extra: string[] = [];
  const initiative = signedNumber(value('initiative'));
  const dex = stats.abilities.dex;
  if (initiative !== null && (dex === null || initiative !== Math.floor((dex - 10) / 2))) extra.push(`**Initiative:** ${value('initiative')}`);
  if (value('gear')) extra.push(`**${english ? 'Gear' : 'Ausrüstung'}:** ${value('gear')}`);
  for (const f of features.extra) extra.push(`**${f.name}.** ${f.text}`.trim());
  let description = extra.join('\n\n');
  if (description.length > MAX_MONSTER_DESCRIPTION) {
    unread.push(description.slice(MAX_MONSTER_DESCRIPTION));
    description = description.slice(0, MAX_MONSTER_DESCRIPTION);
  }
  if (crRaw && !stats.cr) unread.push(`${english ? 'CR' : 'HG'} ${crRaw}`);

  const result = { name: name.slice(0, 80), ac: ac.value === null ? null : Math.min(50, ac.value), hp: hp.value };
  const found: StatBlockField[] = [];
  if (result.name) found.push('name');
  if (result.ac !== null) found.push('ac');
  if (result.hp !== null) found.push('hp');
  for (const [k, v] of Object.entries(stats) as [keyof MonsterStats, unknown][]) {
    if (k === 'abilities' ? hasAbilities : Array.isArray(v) ? v.length > 0 : Boolean(v)) found.push(k);
  }
  if (description) found.push('description');
  return { ...result, description, stats, found, missing: STATBLOCK_CORE.filter((k) => !found.includes(k)), unread };
}

/** Eingelesenes über vorhandene Angaben legen: Gefundenes ersetzt, der Rest bleibt stehen */
export function mergeStatBlock(current: MonsterStats, parsed: ParsedStatBlock): MonsterStats {
  const next = { ...current } as Record<string, unknown>;
  for (const k of parsed.found) {
    if (k in parsed.stats) next[k] = parsed.stats[k as keyof MonsterStats];
  }
  next.abilities = { ...current.abilities };
  for (const a of MONSTER_ABILITIES) if (parsed.stats.abilities[a] !== null) (next.abilities as MonsterStats['abilities'])[a] = parsed.stats.abilities[a];
  return next as MonsterStats;
}
