/**
 * Zufallsgeneratoren für die Vorbereitung: NPCs, Tavernen, Gerüchte und Beute. Alle Tabellen sind eigene Inhalte
 * (keine Buch- oder SRD-Tabellen); `rnd` ist austauschbar, damit sich Ergebnisse testen lassen.
 */
type Rnd = () => number;
const pick = <T>(list: readonly T[], rnd: Rnd): T => list[Math.floor(rnd() * list.length)];
const roll = (n: number, sides: number, rnd: Rnd) => Array.from({ length: n }, () => 1 + Math.floor(rnd() * sides)).reduce((a, b) => a + b, 0);

export const GENERATOR_PEOPLES = ['human', 'dwarf', 'elf', 'halfling', 'gnome', 'orc'] as const;
export type GeneratorPeople = (typeof GENERATOR_PEOPLES)[number];

/** Silben je Volk: Anfang + Ende (Vornamen), dazu Familien-/Beinamen */
const NAME_PARTS: Record<GeneratorPeople, { first: [string[], string[]]; last: string[] }> = {
  human: { first: [['Al', 'Bern', 'Cor', 'Ed', 'Frie', 'Gun', 'Hal', 'Ise', 'Jor', 'Kat', 'Lu', 'Mar', 'Ott', 'Ros', 'Wil', 'Gre'], ['ric', 'hard', 'win', 'mund', 'da', 'lind', 'bert', 'gard', 'ta', 'ina', 'olf', 'run']], last: ['Brandt', 'Eichler', 'Fass', 'Graumantel', 'Hollenbeck', 'Kessler', 'Lindner', 'Mühlstein', 'Rabenhorst', 'Steinhauer', 'Weidenau', 'Zollner'] },
  dwarf: { first: [['Bal', 'Dor', 'Grim', 'Har', 'Kor', 'Mor', 'Thra', 'Ul', 'Bro', 'Dag', 'Hel', 'Ris'], ['grim', 'dan', 'rik', 'bur', 'gar', 'din', 'na', 'hild', 'ra', 'unn']], last: ['Amboss', 'Eisenbart', 'Felsgrund', 'Glutfaust', 'Hammerschlag', 'Kupferbart', 'Steinschild', 'Tiefenstoll'] },
  elf: { first: [['Ae', 'Cael', 'El', 'Fae', 'Ili', 'Lae', 'Mir', 'Nae', 'Syl', 'Thal', 'Va', 'Ys'], ['lien', 'ris', 'wyn', 'driel', 'ndor', 'thas', 'ra', 'nia', 'vel', 'leth']], last: ['Abendtau', 'Blattwind', 'Mondquell', 'Silberzweig', 'Sternlied', 'Taublume', 'Waldesrauschen'] },
  halfling: { first: [['Ber', 'Cal', 'Fin', 'Hil', 'Lo', 'Mer', 'Pip', 'Ro', 'Ti', 'Wen', 'Bel', 'Dai'], ['bo', 'do', 'li', 'ly', 'wick', 'ric', 'sy', 'pa', 'mo', 'rose']], last: ['Apfelbaum', 'Butterblume', 'Grünhügel', 'Honigtopf', 'Kesselflick', 'Langstiel', 'Weidenkorb'] },
  gnome: { first: [['Bim', 'Fiz', 'Gim', 'Nim', 'Pock', 'Tink', 'Zan', 'Wob', 'Quil', 'Ren'], ['ble', 'zel', 'nock', 'wick', 'pin', 'tle', 'li', 'ka', 'bo']], last: ['Funkelrad', 'Kniffelzahn', 'Messingknopf', 'Schräubchen', 'Zahnradwerk', 'Zwirbelbart'] },
  orc: { first: [['Gra', 'Kru', 'Mok', 'Ur', 'Dro', 'Sha', 'Vog', 'Bru', 'Yag', 'Zug'], ['gash', 'nak', 'rok', 'th', 'ga', 'ka', 'mar', 'dush', 'rz']], last: ['Blutfaust', 'Eisenhauer', 'Knochenbrecher', 'Narbengesicht', 'Sturmzahn', 'Wolfsbiss'] },
};

const JOBS = ['Schmiedin', 'Fährmann', 'Kräuterhändlerin', 'Stadtwache', 'Bettler mit gutem Gedächtnis', 'Kartografin', 'Schreiber', 'Pferdehändler', 'Priesterin', 'Fischer', 'Bänkelsängerin', 'Steinmetz', 'Hehlerin', 'Jäger', 'Bäckerin', 'Söldner im Ruhestand', 'Gelehrte', 'Schmuggler', 'Heilerin', 'Totengräber'];
const QUIRKS = ['spricht in der dritten Person', 'sammelt Knöpfe', 'riecht stark nach Zwiebeln', 'misstraut allen Magiern', 'lacht über eigene Witze', 'trägt immer Handschuhe', 'zitiert ständig Sprichwörter', 'hat Angst vor Katzen', 'flüstert, wenn es spannend wird', 'kaut auf einem Grashalm', 'nennt alle „mein Freund“', 'zählt beim Reden an den Fingern mit', 'hat eine auffällige Narbe am Kinn', 'summt eine Melodie, die niemand kennt'];
const MOTIVES = ['will seine Schulden loswerden', 'sucht ein verschwundenes Familienmitglied', 'träumt von einer Reise ans Meer', 'deckt heimlich einen Freund', 'will die Stadtwache bloßstellen', 'hofft auf eine Belohnung', 'möchte in Ruhe gelassen werden', 'plant, die Stadt zu verlassen', 'sucht einen Lehrling', 'will einen alten Groll begleichen'];
const VOICES = ['tiefe, ruhige Stimme', 'schnell und nervös', 'singender Tonfall', 'heiser und leise', 'laut und herzlich', 'gedehnt und gelangweilt', 'präzise, jedes Wort betont'];

export interface GeneratedNpc {
  name: string;
  people: GeneratorPeople;
  job: string;
  quirk: string;
  motive: string;
  voice: string;
}

export function generateName(people: GeneratorPeople, rnd: Rnd = Math.random): string {
  const p = NAME_PARTS[people];
  return `${pick(p.first[0], rnd)}${pick(p.first[1], rnd)} ${pick(p.last, rnd)}`;
}

export function generateNpc(people?: GeneratorPeople, rnd: Rnd = Math.random): GeneratedNpc {
  const pp = people ?? pick(GENERATOR_PEOPLES, rnd);
  return { name: generateName(pp, rnd), people: pp, job: pick(JOBS, rnd), quirk: pick(QUIRKS, rnd), motive: pick(MOTIVES, rnd), voice: pick(VOICES, rnd) };
}

const TAVERN_ADJ = ['Zum Tanzenden', 'Zum Schiefen', 'Zum Goldenen', 'Zum Schlafenden', 'Zum Lachenden', 'Zum Rostigen', 'Zum Grünen', 'Zum Einäugigen', 'Zum Brummenden', 'Zum Verirrten'];
const TAVERN_NOUN = ['Eber', 'Kessel', 'Drachen', 'Hirsch', 'Wanderer', 'Anker', 'Raben', 'Krug', 'Hahn', 'Bären', 'Mond', 'Fass'];
const SPECIALS = ['Pilzeintopf mit dunklem Brot', 'gegrillter Flussbarsch', 'Lammkeule mit Honig', 'scharfe Bohnensuppe', 'Käsepastete', 'Wildschweinbraten', 'gebratene Eier mit Speck', 'Apfelkuchen nach Großmutters Art'];
const DRINKS = ['Rauchbier aus eigenem Fass', 'süßer Met', 'trüber Apfelwein', 'Zwergenstarkbier', 'Elfenwein (überteuert)', 'Kräuterschnaps, der brennt'];
const MOODS = ['laut und voll, ein Barde spielt schief', 'still, alle beobachten die Tür', 'gemütlich, ein Feuer knistert', 'angespannt nach einer Schlägerei', 'feierlich – heute wird eine Hochzeit gefeiert', 'verraucht und düster, Würfelspieler in der Ecke'];
const GUESTS = ['eine Gruppe erschöpfter Söldner', 'ein Händler, der zu viel bezahlt', 'zwei Zwerge im Streit über Erze', 'eine verschleierte Reisende', 'ein betrunkener Priester', 'Bauern, die über Wölfe klagen', 'ein Kind, das Botengänge anbietet', 'ein Barde, der Geschichten sammelt'];

export interface GeneratedTavern {
  name: string;
  host: string;
  special: string;
  drink: string;
  mood: string;
  guests: string[];
}

export function generateTavern(rnd: Rnd = Math.random): GeneratedTavern {
  const g1 = pick(GUESTS, rnd);
  let g2 = pick(GUESTS, rnd);
  for (let i = 0; i < 5 && g2 === g1; i++) g2 = pick(GUESTS, rnd);
  return { name: `${pick(TAVERN_ADJ, rnd)} ${pick(TAVERN_NOUN, rnd)}`, host: generateName(pick(GENERATOR_PEOPLES, rnd), rnd), special: pick(SPECIALS, rnd), drink: pick(DRINKS, rnd), mood: pick(MOODS, rnd), guests: [g1, g2] };
}

const RUMOR_WHO = ['Der Müller', 'Eine Händlerin aus dem Süden', 'Die alte Kräuterfrau', 'Ein Wachmann', 'Der Sohn des Bürgermeisters', 'Eine Fischerin', 'Ein fahrender Priester', 'Die Wirtin'];
const RUMOR_WHAT = [
  'hat nachts Lichter im alten Turm gesehen',
  'schwört, dass im Brunnen etwas singt',
  'erzählt von einem Schatz unter der Kapelle',
  'behauptet, der Steuereintreiber sei ein Gestaltwandler',
  'hat gehört, dass im Wald Wölfe auf zwei Beinen laufen',
  'weiß, dass eine Karawane spurlos verschwunden ist',
  'sagt, im Moor treibe ein Geist sein Unwesen',
  'flüstert, die Diebesgilde suche neue Mitglieder',
  'meint, die Mine sei nicht wegen Einsturz geschlossen worden',
  'berichtet von einem Fremden, der mit Edelsteinen bezahlt',
];
const RUMOR_TRUTH = ['wahr', 'teilweise wahr', 'übertrieben', 'falsch – aber mit wahrem Kern', 'völlig falsch'];

export interface GeneratedRumor {
  text: string;
  truth: string;
}

export function generateRumor(rnd: Rnd = Math.random): GeneratedRumor {
  return { text: `${pick(RUMOR_WHO, rnd)} ${pick(RUMOR_WHAT, rnd)}.`, truth: pick(RUMOR_TRUTH, rnd) };
}

export const LOOT_TIERS = ['1-4', '5-10', '11-16', '17-20'] as const;
export type LootTier = (typeof LOOT_TIERS)[number];
const TRINKETS = ['ein Silberring mit eingravierter Rune', 'ein Würfel aus Knochen, der immer 6 zeigt', 'eine Taschenuhr ohne Zeiger', 'ein versiegelter Brief', 'eine Feder, die nie nass wird', 'ein Schlüssel ohne Schloss', 'eine kleine Glasphiole mit Sand', 'ein Medaillon mit dem Bild eines Fremden', 'eine Karte mit einem roten Kreuz', 'ein polierter Achat'];
const GEM_VALUES: Record<LootTier, number[]> = { '1-4': [10, 25], '5-10': [50, 100], '11-16': [100, 500], '17-20': [500, 1000] };

export interface GeneratedLoot {
  coins: { cp: number; sp: number; ep: number; gp: number; pp: number };
  gems: { name: string; value: number }[];
  trinket: string | null;
  /** zufällige Gegenstände aus der Gegenstands-Datenbank */
  items: { name: string; ref: string | null; weight: number }[];
}

/** Beute: Münzen nach Stufenbereich, ggf. Edelsteine, Kuriosität und 0–2 Gegenstände aus `catalog` */
export function generateLoot(tier: LootTier, catalog: { id: string; name: string; weight: number }[] = [], rnd: Rnd = Math.random): GeneratedLoot {
  const t = LOOT_TIERS.indexOf(tier);
  const coins = {
    cp: t === 0 ? roll(3, 6, rnd) * 10 : 0,
    sp: t <= 1 ? roll(2, 6, rnd) * 10 : 0,
    ep: 0,
    gp: [roll(2, 6, rnd) * 2, roll(3, 6, rnd) * 10, roll(4, 6, rnd) * 50, roll(6, 6, rnd) * 100][t],
    pp: t >= 2 ? roll(t === 2 ? 1 : 3, 6, rnd) * 10 : 0,
  };
  const gemCount = t === 0 ? (rnd() < 0.3 ? 1 : 0) : roll(1, 3 + t, rnd) - 1;
  const gems = Array.from({ length: gemCount }, () => ({ name: pick(['Achat', 'Jaspis', 'Mondstein', 'Granat', 'Perle', 'Topas', 'Bernstein', 'Amethyst', 'Rubin', 'Saphir'], rnd), value: pick(GEM_VALUES[tier], rnd) }));
  const trinket = rnd() < 0.5 ? pick(TRINKETS, rnd) : null;
  const n = catalog.length ? Math.floor(rnd() * 3) : 0;
  const items = Array.from({ length: n }, () => {
    const c = pick(catalog, rnd);
    return { name: c.name, ref: c.id, weight: c.weight };
  });
  return { coins, gems, trinket, items };
}
