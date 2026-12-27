import { describe, expect, it } from 'vitest';
import { limitedAbilities, mergeStatBlock, monsterOffense, monsterStatsSchema, parseStatBlock } from '@zauberbuch/shared';

const GOBLIN_DE = `Goblin
Kleiner Humanoide (Goblinoide), neutral böse
Rüstungsklasse 15 (Lederrüstung, Schild)
Trefferpunkte 7 (2W6)
Bewegungsrate 9 m
STR GES KON INT WEI CHA
8 (−1) 14 (+2) 10 (+0) 10 (+0) 8 (−1) 8 (−1)
Fertigkeiten Heimlichkeit +6
Sinne Dunkelsicht 18 m, Passive Wahrnehmung 9
Sprachen Gemeinsprache, Goblinisch
Herausforderungsgrad 1/4 (50 EP)
Flinkes Entkommen. Der Goblin kann in jedem seiner Züge die Rückzugs- oder Verstecken-Aktion als Bonus-
aktion ausführen.
AKTIONEN
Krummsäbel. Nahkampfwaffenangriff: +4 auf Treffer, Reichweite 1,5 m, ein
Ziel. Treffer: 5 (1W6 + 2) Hiebschaden.
Kurzbogen. Fernkampfwaffenangriff: +4 auf Treffer, Reichweite 24/96 m, ein Ziel. Treffer: 5 (1W6 + 2) Stichschaden.`;

const DRAGON_EN = `Young Test Dragon

Large dragon, chaotic evil

Armor Class 18 (natural armor)

Hit Points 178 (17d10 + 85)

Speed 40 ft., climb 40 ft., fly 80 ft.

STR
23 (+6)
DEX
10 (+0)
CON
21 (+5)
INT
14 (+2)
WIS
11 (+0)
CHA
19 (+4)

Saving Throws Dex +4, Con +9, Wis +4, Cha +8

Skills Perception +8, Stealth +4

Damage Resistances cold; bludgeoning, piercing, and slashing from nonmagical attacks

Damage Immunities fire

Condition Immunities charmed, frightened

Senses blindsight 30 ft., darkvision 120 ft., passive Perception 18

Languages Common, Draconic

Challenge 10 (5,900 XP) Proficiency Bonus +4

Legendary Resistance (3/Day). If the dragon fails a saving throw, it can choose to succeed instead.

Innate Spellcasting. The dragon's spellcasting ability is Charisma (spell save DC 16). It can cast the following spells:

At will: detect magic, light

1/day each: fireball, haste

Actions

Multiattack. The dragon makes three attacks: one with its bite and two with its claws.

Bite. Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 17 (2d10 + 6) piercing damage plus 3 (1d6) fire damage.

Claw. Melee Weapon Attack: +10 to hit, reach 5 ft., one target. Hit: 13 (2d6 + 6) slashing damage.

Fire Breath (Recharge 5–6). The dragon exhales fire in a 30-foot cone. Each creature in that area must make a DC 17 Dexterity saving throw.

Reactions

Parry. The dragon adds 4 to its AC against one melee attack.

Legendary Actions

The dragon can take 3 legendary actions, choosing from the options below.

Detect. The dragon makes a Wisdom (Perception) check.

Wing Attack (Costs 2 Actions). The dragon beats its wings.

Lair Actions

On initiative count 20, magma erupts from the ground.

Environment: Mountain`;

const BEAST_2024 = `GIANT TEST LIZARD
Huge Beast, Unaligned\\
AC 14  Initiative −1 (9)\\
HP 85 (9d12 + 27)\\
Speed 30 ft., Swim 50 ft.\\
MOD SAVE MOD SAVE MOD SAVE\\
Str 21 +5 +8 Dex 9 −1 −1 Con 17 +3 +3\\
Int 2 −4 −4 Wis 10 +0 +0 Cha 7 −2 −2\\
Skills Stealth +5
Immunities Poison; Charmed, Exhaustion
Gear Leather Collar
Senses Passive Perception 10
Languages None
CR 5 (XP 1,800; PB +3)
Traits
Hold Breath. The lizard can hold its breath for 1 hour.
Actions
Bite. Melee Attack Roll: +8, reach 5 ft. Hit: 21 (3d10 + 5) Piercing damage.
Roar. Wisdom Saving Throw: DC 13, each enemy within 30 feet. Failure: The target has the Frightened condition. Success: Nothing happens.
Bonus Actions
Dash. The lizard moves up to its Speed.`;

const NEW_DE = `Testschatten
Mittelgroßer Untoter, chaotisch böse
RK 12 Initiative +4 (14)
TP 27 (5W8 + 5)
Bewegungsrate 12 m
STR 6 −2 −2
GES 14 +2 +4
KON 13 +1 +1
INT 6 −2 −2
WEI 10 +0 +0
CHA 8 −1 −1
Anfälligkeiten Gleißend
Resistenzen Blitz, Feuer, Kälte, Säure,
Schall
Immunitäten Gift, Nekrotisch; Erschöpft, Verängstigt, Gelähmt, Vergiftet
Sinne Dunkelsicht 18 m; Passive Wahrnehmung 10
Sprachen —
HG 1/2 (EP 100; ÜB +2)
Merkmale
Formlos. Der Schatten kann sich durch einen Spalt von 2,5 cm bewegen.
Aktionen
Zehrender Streich. Nahkampfangriffswurf: +4, Reichweite 1,5 m. Treffer: 5 (1W6 + 2) nekrotischer Schaden.
Bonusaktionen
Schattentarnung (2/Tag). Der Schatten führt im dämmrigen Licht die Verstecken-Aktion aus.`;

const MARKDOWN_DE = `> ## Aschenwitwe
> *Große Monstrosität, gesinnungslos*
>
> ---
> **Rüstungsklasse** 15 (natürliche Rüstung)
> **Trefferpunkte** 102 (12W10 + 36)
> **Bewegungsrate** 9 m, Klettern 9 m
>
> | STR | GES | KON | INT | WEI | CHA |
> |:---:|:---:|:---:|:---:|:---:|:---:|
> | 17 (+3) | 14 (+2) | 16 (+3) | 3 (-4) | 12 (+1) | 6 (-2) |
>
> - **Fertigkeiten** [[Regeln#Heimlichkeit|Heimlichkeit]] +5
> - **Sprachen** -
> - **Herausforderungsgrad** 5 (1.800 EP)
>
> ***Spinnenklettern.*** Klettert an Decken.
>
> ### Aktionen
> ***Biss.*** *Nahkampfwaffenangriff:* +6 auf Treffer. *Treffer:* 12 (2W8 + 3) Stichschaden.
>
> ### Netz (Aufladung 5–6):
> Ein Ziel wird festgesetzt.`;

const abilities = (s: { abilities: Record<string, number | null> }) => Object.values(s.abilities);
const names = (l: { name: string }[]) => l.map((f) => f.name);

describe('Werteblock aus Text', () => {
  it('deutsch 2014, mit Zeilenumbrüchen mitten im Satz', () => {
    const p = parseStatBlock(GOBLIN_DE)!;
    expect(p).toMatchObject({ name: 'Goblin', ac: 15, hp: 7, missing: [], unread: [], description: '' });
    expect(p.stats).toMatchObject({ size: 'small', type: 'Humanoide (Goblinoide)', alignment: 'neutral böse', acNote: 'Lederrüstung, Schild', hitDice: '2W6', speed: '9 m', skills: 'Heimlichkeit +6', senses: 'Dunkelsicht 18 m, Passive Wahrnehmung 9', languages: 'Gemeinsprache, Goblinisch', cr: '1/4' });
    expect(abilities(p.stats)).toEqual([8, 14, 10, 10, 8, 8]);
    expect(p.stats.traits).toEqual([{ name: 'Flinkes Entkommen', text: 'Der Goblin kann in jedem seiner Züge die Rückzugs- oder Verstecken-Aktion als Bonusaktion ausführen.' }]);
    expect(p.stats.actions).toEqual([
      { name: 'Krummsäbel', text: 'Nahkampfwaffenangriff: +4 auf Treffer, Reichweite 1,5 m, ein Ziel. Treffer: 5 (1W6 + 2) Hiebschaden.' },
      { name: 'Kurzbogen', text: 'Fernkampfwaffenangriff: +4 auf Treffer, Reichweite 24/96 m, ein Ziel. Treffer: 5 (1W6 + 2) Stichschaden.' },
    ]);
  });

  it('englisch 2014 von einer Webseite, mit Zaubern, Reaktionen, legendären Aktionen und Hort', () => {
    const p = parseStatBlock(DRAGON_EN)!;
    expect(p).toMatchObject({ name: 'Young Test Dragon', ac: 18, hp: 178, missing: [], unread: [] });
    expect(p.stats).toMatchObject({ size: 'large', type: 'dragon', alignment: 'chaotic evil', hitDice: '17d10 + 85', saves: 'Dex +4, Con +9, Wis +4, Cha +8', resistances: 'cold; bludgeoning, piercing, and slashing from nonmagical attacks', immunities: 'fire', conditionImmunities: 'charmed, frightened', cr: '10', habitat: 'Mountain' });
    expect(abilities(p.stats)).toEqual([23, 10, 21, 14, 11, 19]);
    expect(names(p.stats.traits)).toEqual(['Legendary Resistance (3/Day)', 'Innate Spellcasting']);
    expect(p.stats.traits[1].text).toContain('\n\nAt will: detect magic, light\n\n1/day each: fireball, haste');
    expect(names(p.stats.actions)).toEqual(['Multiattack', 'Bite', 'Claw', 'Fire Breath (Recharge 5–6)']);
    expect(names(p.stats.reactions)).toEqual(['Parry']);
    expect(names(p.stats.legendaryActions)).toEqual(['', 'Detect', 'Wing Attack (Costs 2 Actions)']);
    expect(p.description).toBe('**Lair Actions.** On initiative count 20, magma erupts from the ground.');
    // die Kampfhilfe versteht das Ergebnis
    expect(limitedAbilities(p.stats).map((a) => a.name)).toEqual(['Legendary Resistance', 'Fire Breath']);
    expect(monsterOffense(p.stats)).toMatchObject({ attack: 10, dc: 17 });
  });

  it('englisch 2024: Rettungswürfe aus der Tabelle, gemeinsame Immunitäten, Ausrüstung', () => {
    const p = parseStatBlock(BEAST_2024)!;
    expect(p).toMatchObject({ name: 'Giant Test Lizard', ac: 14, hp: 85, missing: [], unread: [], description: '**Gear:** Leather Collar' });
    expect(p.stats).toMatchObject({ size: 'huge', type: 'Beast', alignment: 'Unaligned', acNote: '', speed: '30 ft., Swim 50 ft.', saves: 'Str +8', immunities: 'Poison', conditionImmunities: 'Charmed, Exhaustion', cr: '5' });
    expect(abilities(p.stats)).toEqual([21, 9, 17, 2, 10, 7]);
    expect(names(p.stats.traits)).toEqual(['Hold Breath']);
    expect(names(p.stats.actions)).toEqual(['Bite', 'Roar']);
    expect(p.stats.actions[1].text).toContain('Success: Nothing happens.');
    expect(names(p.stats.bonusActions)).toEqual(['Dash']);
    expect(monsterOffense(p.stats)).toMatchObject({ dpr: 21, attack: 8, dc: 13 });
  });

  it('deutsch 2024: umbrochene Resistenzen, abweichende Initiative, leere Sprachen', () => {
    const p = parseStatBlock(NEW_DE)!;
    expect(p).toMatchObject({ name: 'Testschatten', ac: 12, hp: 27, missing: [], unread: [], description: '**Initiative:** +4 (14)' });
    expect(p.stats).toMatchObject({ size: 'medium', type: 'Untoter', saves: 'GES +4', vulnerabilities: 'Gleißend', resistances: 'Blitz, Feuer, Kälte, Säure, Schall', immunities: 'Gift, Nekrotisch', conditionImmunities: 'Erschöpft, Verängstigt, Gelähmt, Vergiftet', languages: '', cr: '1/2' });
    expect(abilities(p.stats)).toEqual([6, 14, 13, 6, 10, 8]);
    expect(names(p.stats.bonusActions)).toEqual(['Schattentarnung (2/Tag)']);
  });

  it('Markdown mit Tabelle, Verweisen und Überschriften als Namen', () => {
    const p = parseStatBlock(MARKDOWN_DE)!;
    expect(p).toMatchObject({ name: 'Aschenwitwe', ac: 15, hp: 102, missing: [], unread: [] });
    expect(p.stats).toMatchObject({ size: 'large', type: 'Monstrosität', alignment: 'gesinnungslos', skills: 'Heimlichkeit +5', cr: '5' });
    expect(abilities(p.stats)).toEqual([17, 14, 16, 3, 12, 6]);
    expect(names(p.stats.traits)).toEqual(['Spinnenklettern']);
    expect(p.stats.actions).toEqual([
      { name: 'Biss', text: 'Nahkampfwaffenangriff: +6 auf Treffer. Treffer: 12 (2W8 + 3) Stichschaden.' },
      { name: 'Netz (Aufladung 5–6)', text: 'Ein Ziel wird festgesetzt.' },
    ]);
  });

  it.each([['deutsch', GOBLIN_DE.replace('Bonus-\naktion', 'Bonusaktion')], ['englisch', DRAGON_EN]])('alles in einer Zeile: %s', (_l, text) => {
    const whole = parseStatBlock(text)!;
    const flat = parseStatBlock(text.replace(/\s*\n\s*/g, ' '))!;
    expect(flat).toMatchObject({ name: whole.name, ac: whole.ac, hp: whole.hp, missing: [] });
    for (const k of ['size', 'type', 'alignment', 'speed', 'abilities', 'saves', 'skills', 'senses', 'languages', 'cr'] as const) expect(flat.stats[k], k).toEqual(whole.stats[k]);
    expect(names(flat.stats.actions)).toEqual(names(whole.stats.actions));
    expect(names(flat.stats.traits)).toEqual(names(whole.stats.traits));
  });

  it('meldet Fehlendes und nicht Zugeordnetes, lehnt gewöhnlichen Text ab', () => {
    const p = parseStatBlock('Mein Buch S. 12\nWolf\nMittelgroßes Tier, gesinnungslos\nRK 13\nTP 11 (2W8 + 2)\nHG unbekannt')!;
    expect(p.name).toBe('Wolf');
    expect(p.missing).toEqual(['speed', 'abilities', 'cr', 'actions']);
    expect(p.unread).toEqual(['Mein Buch S. 12', 'HG unbekannt']);
    expect(parseStatBlock('')).toBeNull();
    expect(parseStatBlock('Die Gruppe trifft im Wald auf einen Wolf. Speed ist wichtig.')).toBeNull();
  });

  it('verliert überlange Texte nicht und bleibt bei Unsinn schnell', () => {
    const long = `${GOBLIN_DE}\nRede. ${'Der Goblin redet viel. '.repeat(200)}`;
    const p = parseStatBlock(long)!;
    const parts = p.stats.actions.slice(2);
    expect(parts.length).toBe(2);
    expect(parts.map((f) => f.text).join(' ')).toBe('Der Goblin redet viel. '.repeat(200).trim());
    const start = Date.now();
    for (const junk of ['A'.repeat(40000), '('.repeat(40000), 'Ab '.repeat(13000), `RK 5 TP 5 HG 5 ${'Ab (cd '.repeat(5000)}`, '[['.repeat(20000), '*'.repeat(40000), '<'.repeat(40000)]) parseStatBlock(junk);
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('Übernehmen ersetzt nur Gefundenes', () => {
    const current = monsterStatsSchema.parse({ habitat: 'Höhle', cr: '3', abilities: { str: 12, cha: 9 }, reactions: [{ name: 'Parade', text: '…' }] });
    const next = mergeStatBlock(current, parseStatBlock('Wolf\nMittelgroßes Tier, gesinnungslos\nRK 13\nTP 11 (2W8 + 2)\nSTR 14 (+2) GES 15 (+2)\nHG 1/4')!);
    expect(next).toMatchObject({ habitat: 'Höhle', cr: '1/4', size: 'medium', reactions: [{ name: 'Parade' }] });
    expect(next.abilities).toMatchObject({ str: 14, dex: 15, con: null, cha: 9 });
  });
});
