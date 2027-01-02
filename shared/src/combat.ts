import { z } from 'zod';
import { DAMAGE_TYPES, type DamageType } from './enums';
import type { Advancement } from './lifestyle';
import { damageDiceSchema } from './schemas';
import type { CombatEventDto } from './combatEvents';
import type { BeastAttack, SheetCompanion } from './character';
import { limitedAbilitiesSchema, type LimitedAbility } from './abilities';

/**
 * Kampfhilfe: Der Dungeon Master führt pro Geschichte Kämpfe mit Spielercharakteren (Werte live und nur lesend
 * aus den Charakterbögen) und selbst angelegten Monstern. Mitspieler sehen dieselbe Ansicht nur lesend.
 */

export const CONDITIONS = [
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
  'exhaustion',
  'concentrating',
] as const;
export type Condition = (typeof CONDITIONS)[number];

/** Grober Zustand für verdeckte Monster (und für die Farbe des Lebensbalkens) */
export type HealthStatus = 'unharmed' | 'injured' | 'bloodied' | 'down';

export function healthStatus(current: number, max: number): HealthStatus {
  if (current <= 0) return 'down';
  if (max <= 0 || current >= max) return 'unharmed';
  return current * 2 <= max ? 'bloodied' : 'injured';
}

export const MAX_COMBATANTS = 60;

const initiative = z.number().int().min(-20).max(99).nullable();
/** Zustand mit optionaler Dauer (Züge des Betroffenen) und Notiz (z. B. Zauber bei Konzentration) */
export const conditionEntrySchema = z.object({
  condition: z.enum(CONDITIONS),
  rounds: z.number().int().min(1).max(100).nullable().optional().default(null),
  note: z.string().trim().max(80).optional().default(''),
});
export type ConditionEntry = z.output<typeof conditionEntrySchema>;
/** Eingabe: einfache Namen (wie bisher) oder Einträge mit Dauer */
const conditions = z.array(z.union([z.enum(CONDITIONS), conditionEntrySchema])).max(CONDITIONS.length * 2);

/** Eingabe vereinheitlichen: Namen → Einträge, je Zustand nur der letzte Eintrag, ungültige verwerfen */
export function normalizeConditions(list: unknown): ConditionEntry[] {
  if (!Array.isArray(list)) return [];
  const map = new Map<Condition, ConditionEntry>();
  for (const raw of list) {
    const parsed = conditionEntrySchema.safeParse(typeof raw === 'string' ? { condition: raw } : raw);
    if (parsed.success) {
      map.delete(parsed.data.condition);
      map.set(parsed.data.condition, parsed.data);
    }
  }
  return [...map.values()];
}

/**
 * Ende eines Zugs: Dauer der Zustände des Teilnehmers um eins verringern. Zustände, deren Dauer abläuft, enden.
 */
export function tickConditions(list: ConditionEntry[]): { kept: ConditionEntry[]; expired: ConditionEntry[] } {
  const kept: ConditionEntry[] = [];
  const expired: ConditionEntry[] = [];
  for (const c of list) {
    if (c.rounds === null) kept.push(c);
    else if (c.rounds <= 1) expired.push(c);
    else kept.push({ ...c, rounds: c.rounds - 1 });
  }
  return { kept, expired };
}

/** Rettungswurf auf Konstitution bei Schaden während Konzentration: SG 10 oder halber Schaden (der höhere Wert) */
export const concentrationDc = (damage: number) => Math.max(10, Math.floor(Math.abs(damage) / 2));

/** Hinweise des Servers nach einer Aktion (für den DM als Meldung) */
export type CombatNotice =
  | { type: 'expired'; name: string; condition: Condition; note: string }
  /** Zauberfläche auf der Karte abgelaufen (name leer: shape nennen) */
  | { type: 'zoneExpired'; name: string; shape: 'sphere' | 'cone' | 'line' | 'cube' }
  | { type: 'concentrationCheck'; name: string; dc: number; note: string }
  | { type: 'concentrationLost'; name: string; note: string }
  /** Tiergestalt auf 0 TP: Rückverwandlung (note = Name der Gestalt) */
  | { type: 'wildShapeEnded'; name: string; note: string }
  /** Monster: Konzentrationswurf sofort gewürfelt; Charakter: Aufforderung an den Spieler geschickt (roll = null) */
  | { type: 'concentrationRoll'; name: string; dc: number; note: string; roll: number | null; total: number | null; success: boolean | null }
  | { type: 'initiative'; rolls: InitiativeRoll[] }
  /** Aufladung zu Zugbeginn: W6 gegen die Zahl der Fähigkeit */
  | { type: 'recharge'; name: string; ability: string; roll: number; success: boolean }
  /** geplantes Ereignis eingetreten; names = von selbst dazugekommene Monster */
  | { type: 'event'; name: string; names: string[] }
  | { type: 'deathSave'; name: string; roll: number; result: DeathSaveResult; successes: number; failures: number };

/** Todesrettungswurf: Ergebnis eines Wurfs */
export type DeathSaveResult = 'success' | 'failure' | 'critFailure' | 'revived' | 'stable' | 'dead';
export const deathSaveSchema = z.discriminatedUnion('action', [
  /** own = Augenzahl des selbst gewürfelten W20 */
  z.object({ action: z.literal('roll'), own: z.number().int().min(1).max(20).optional() }),
  z.object({ action: z.literal('set'), successes: z.number().int().min(0).max(3), failures: z.number().int().min(0).max(3) }),
]);

/** Regeln (SRD 5.1): ≥ 10 Erfolg, sonst Fehlschlag; natürliche 1 = zwei Fehlschläge, natürliche 20 = 1 TP zurück */
export function applyDeathSave(roll: number, successes: number, failures: number): { successes: number; failures: number; result: DeathSaveResult; revived: boolean } {
  if (roll === 20) return { successes: 0, failures: 0, result: 'revived', revived: true };
  if (roll === 1) failures = Math.min(3, failures + 2);
  else if (roll >= 10) successes = Math.min(3, successes + 1);
  else failures = Math.min(3, failures + 1);
  const result: DeathSaveResult = failures >= 3 ? 'dead' : successes >= 3 ? 'stable' : roll === 1 ? 'critFailure' : roll >= 10 ? 'success' : 'failure';
  return { successes, failures, result, revived: false };
}

export const encounterInputSchema = z.object({
  storyId: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(100),
});

export const encounterUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    round: z.number().int().min(1).max(9999).optional(),
    turnCombatantId: z.string().max(64).nullable().optional(),
    ended: z.boolean().optional(),
    /** Karte verknüpfen (null = lösen) */
    mapId: z.string().max(64).nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });

export const addCharactersSchema = z.object({
  characterIds: z.array(z.string().min(1).max(64)).min(1).max(MAX_COMBATANTS),
});

export const addMonsterSchema = z.object({
  name: z.string().trim().min(1).max(80),
  count: z.number().int().min(1).max(20).optional().default(1),
  ac: z.number().int().min(0).max(50).nullable().optional().default(null),
  hpMax: z.number().int().min(0).max(9999),
  initiative: initiative.optional().default(null),
  /** Bonus auf den Initiativewurf (GES-Modifikator) */
  initiativeBonus: z.number().int().min(-10).max(20).optional().default(0),
  /** Herausforderungsgrad (z. B. „1/4“); leer = aus der Vorlage */
  cr: z.string().trim().max(10).optional().default(''),
  /** Ohne feste Initiative: einzeln je Monster würfeln, einmal für die ganze Gruppe oder gar nicht */
  rollInitiative: z.enum(['each', 'group', 'none']).optional().default('none'),
  hideStats: z.boolean().optional().default(true),
  /** Spieler erfahren nichts davon, bis der DM aufdeckt */
  hidden: z.boolean().optional().default(false),
  /** Verbündeter NPC statt Monster */
  allied: z.boolean().optional().default(false),
  /** Nur für DM/Admin sichtbar (z. B. aus der Monster-Datenbank) */
  attack: z.string().trim().max(1000).optional().default(''),
  description: z.string().trim().max(5000).optional().default(''),
  damageDice: damageDiceSchema.optional().nullable().default(null),
  damageType: z.enum(DAMAGE_TYPES).optional().nullable().default(null),
  /** Vorlage aus der DM-Datenbank (Werteblock im Kampf öffnen) */
  templateId: z.string().min(1).max(64).nullable().optional().default(null),
  /** NPC aus dem Verzeichnis der Geschichte: sein Bild kommt auf die Figur */
  npcId: z.string().min(1).max(64).nullable().optional().default(null),
  /** Zusätzlich als Vorlage in der DM-Datenbank speichern */
  saveAsTemplate: z.boolean().optional().default(false),
}).superRefine((v, ctx) => {
  // Würfel und Schadensart nur gemeinsam (wie bei Zaubern)
  if (v.damageDice && !v.damageType) ctx.addIssue({ code: 'custom', path: ['damageType'], message: 'damage_type_required' });
  if (v.damageType && !v.damageDice) ctx.addIssue({ code: 'custom', path: ['damageDice'], message: 'damage_dice_required' });
});
export type AddMonsterInput = z.input<typeof addMonsterSchema>;

/** Für Spieler-Teilnehmer sind nur Initiative und Zustände änderbar */
export const combatantUpdateSchema = z
  .object({
    initiative: initiative.optional(),
    conditions: conditions.optional(),
    name: z.string().trim().min(1).max(80).optional(),
    ac: z.number().int().min(0).max(50).nullable().optional(),
    initiativeBonus: z.number().int().min(-10).max(20).optional(),
    cr: z.string().trim().max(10).optional(),
    hpMax: z.number().int().min(0).max(9999).optional(),
    hpCurrent: z.number().int().min(0).max(9999).optional(),
    hideStats: z.boolean().optional(),
    hidden: z.boolean().optional(),
    abilities: limitedAbilitiesSchema.optional(),
    attack: z.string().trim().max(1000).optional(),
    description: z.string().trim().max(5000).optional(),
    damageDice: damageDiceSchema.optional().nullable(),
    damageType: z.enum(DAMAGE_TYPES).optional().nullable(),
    /** Boss-Monster: legendäre Aktionen/Resistenzen */
    legendaryMax: z.number().int().min(0).max(5).optional(),
    legendaryUsed: z.number().int().min(0).max(5).optional(),
    resistMax: z.number().int().min(0).max(5).optional(),
    resistUsed: z.number().int().min(0).max(5).optional(),
    /** Taktik-Notiz des DMs (z. B. „flieht bei halben LP“) */
    tactics: z.string().trim().max(300).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
export type CombatantUpdate = z.input<typeof combatantUpdateSchema>;

/** Zug-Tracker: Aktion, Bonusaktion, Reaktion abhaken (DM oder Besitzer des Charakters) */
export const turnStateSchema = z.object({ action: z.boolean().optional(), bonus: z.boolean().optional(), reaction: z.boolean().optional() });
export interface TurnState {
  action: boolean;
  bonus: boolean;
  reaction: boolean;
  /** in diesem Zug zurückgelegte Meter (aus dem Ziehen der Figur) */
  moved: number;
}

/** Vorgeplanter Zug: Aktion (Angriff, Zauber oder Standardaktion), Ziele, Bonusaktion und Notiz */
export const TURN_PLAN_KINDS = ['attack', 'spell', 'dash', 'dodge', 'disengage', 'help', 'hide', 'ready', 'item', 'other'] as const;
export type TurnPlanKind = (typeof TURN_PLAN_KINDS)[number];
export const turnPlanSchema = z.object({
  kind: z.enum(TURN_PLAN_KINDS),
  /** Name des Angriffs bzw. Zaubers aus dem Bogen */
  name: z.string().trim().max(150).default(''),
  /** Teilnehmer dieses Kampfs */
  targets: z.array(z.string().min(1).max(64)).max(20).default([]),
  bonus: z.string().trim().max(120).default(''),
  note: z.string().trim().max(300).default(''),
});
export type TurnPlan = z.infer<typeof turnPlanSchema>;
export const turnPlanInputSchema = z.object({ plan: turnPlanSchema.nullable() });

/** Rettungswurf anfordern: Attribut, SG, Teilnehmer, Anlass (z. B. „Feuerball“) */
export const SAVE_ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export const saveRequestSchema = z.object({
  ability: z.enum(SAVE_ABILITIES),
  dc: z.number().int().min(1).max(40),
  label: z.string().trim().max(80).default(''),
  combatantIds: z.array(z.string().min(1).max(64)).min(1).max(MAX_COMBATANTS),
  /** Schaden bei Fehlschlag: Zahl („28“) oder Würfel („8W6“, „2d10+3“) – der Server würfelt */
  damage: z.string().trim().max(30).default(''),
  halfOnSuccess: z.boolean().default(true),
  /** Schaden automatisch anwenden, sobald alle gewürfelt haben */
  autoApply: z.boolean().default(false),
  /** false = der DM würfelt auch für Monster selbst und trägt die Ergebnisse ein */
  rollMonsters: z.boolean().default(true),
});
export const saveApplySchema = z.object({
  damage: z.number().int().min(0).max(9999),
  /** bei Erfolg halber Schaden (sonst keiner) */
  halfOnSuccess: z.boolean().default(true),
});
export interface SaveRequestDto {
  id: string;
  ability: (typeof SAVE_ABILITIES)[number];
  dc: number;
  label: string;
  entries: { combatantId: string; name: string; kind: 'character' | 'monster' | 'ally'; roll: number | null; bonus: number | null; total: number | null; success: boolean | null; canRoll: boolean }[];
  /** vorab gewürfelter Schaden (Ausdruck, Summe) */
  damage: { expr: string; total: number; rolls: number[] } | null;
  halfOnSuccess: boolean;
  autoApply: boolean;
}

/** Schaden (negativ) oder Heilung (positiv) für Monster */
export const hpDeltaSchema = z.object({ delta: z.number().int().min(-9999).max(9999) });

/** Spielermodus der Kampfhilfe für Admins (wird im Konto gespeichert) */
export const playerModeSchema = z.object({ asPlayer: z.boolean() });

/** Initiative für Monster und NPCs würfeln: nur fehlende oder alle neu */
export const rollInitiativeSchema = z.object({ which: z.enum(['missing', 'all']) });

export interface InitiativeRoll {
  name: string;
  roll: number;
  bonus: number;
  total: number;
}

export const turnSchema = z.object({ direction: z.union([z.literal(1), z.literal(-1)]) });

export interface CombatantDto {
  id: string;
  /** ally = verbündeter NPC (wird wie ein Monster vom DM gepflegt) */
  kind: 'character' | 'monster' | 'ally';
  name: string;
  initiative: number | null;
  /** Monster/NPC: Initiativebonus – nur für DM/Admin, sonst null */
  initiativeBonus: number | null;
  /** Monster/NPC: Herausforderungsgrad – nur für DM/Admin, sonst null */
  cr: string | null;
  /** Spielercharakter: Stufe (für die Schwierigkeit der Begegnung) */
  level: number | null;
  /** Spielercharakter in Tiergestalt: Name der Gestalt (RK/TP sind dann die der Gestalt) */
  wildShape?: string | null;
  /** Spielercharakter: hat Inspiration */
  inspiration: boolean;
  /** Spielercharaktere: Todesrettungswürfe aus dem Bogen (null bei Monstern) */
  deathSaves: { successes: number; failures: number } | null;
  /** darf Todesrettungswürfe würfeln (Besitzer oder DM) */
  canDeathSave: boolean;
  /** RK als Text (Charakterbogen erlaubt z. B. „16+1“); null = verborgen oder unbekannt */
  ac: string | null;
  hpCurrent: number | null;
  hpMax: number | null;
  hpTemp: number | null;
  status: HealthStatus;
  /** Monster: Werte sind für Spieler verborgen (Spieler erhalten dann keine Zahlen) */
  hideStats: boolean;
  conditions: Condition[];
  /** Dieselben Zustände mit Dauer und Notiz */
  conditionDetails: ConditionEntry[];
  /** Spielercharakter: Besitzer und Link zum Bogen (wenn der Betrachter ihn öffnen darf) */
  owner: string | null;
  characterId: string | null;
  /** Monster/NPC: Angriff und Beschreibung – nur für DM/Admin, für Spieler immer null */
  attack: string | null;
  description: string | null;
  /** Monster/NPC: Schaden wie bei Zaubern – nur für DM/Admin */
  damage: { dice: string; type: DamageType } | null;
  /** Monster/NPC aus der DM-Datenbank: Vorlage zum Öffnen des Werteblocks – nur für DM/Admin */
  templateId: string | null;
  /** Bewegungsrate in Metern (Spielercharakter: Bogen; Monster/NPC: Werteblock, nur DM) – null = unbekannt */
  speed: number | null;
  turnState: TurnState;
  /** darf Aktion/Bonus/Reaktion abhaken (DM oder Besitzer) */
  canTrack: boolean;
  /** vorgeplanter Zug – nur für den Besitzer des Charakters und den DM, sonst null */
  plan: TurnPlan | null;
  /** eigener Charakter: darf den Zug vorplanen */
  canPlan: boolean;
  /** Boss-Monster (nur DM, sonst null) */
  legendary: { max: number; used: number; resistMax: number; resistUsed: number } | null;
  /** Spieler sehen diesen Teilnehmer nicht (für sie fehlt er ganz in der Liste) */
  hidden: boolean;
  /** begrenzte Fähigkeiten (nur DM, sonst leer) */
  abilities: LimitedAbility[];
  /** Taktik-Notiz (nur DM, sonst null) */
  tactics?: string | null;
  /** Bild aus Bogen, NPC-Verzeichnis oder Monster-Datenbank */
  portraitUrl?: string;
  /** Begleiter eines Spielercharakters (kind = ally): Werte aus dessen Bogen */
  companion?: CombatCompanionDto | null;
  /** Spielercharakter: Begleiter im Bogen, die man holen oder wegschicken kann (nur Besitzer und DM, sonst leer) */
  companions?: { rid: string; name: string; joined: boolean }[];
}

export interface CombatCompanionDto {
  kind: SheetCompanion['kind'];
  /** Name des Charakters, zu dem er gehört */
  master: string;
  /** gehört dem Betrachter */
  own: boolean;
  /** Initiative des Charakters in diesem Kampf (null = noch keine oder nicht dabei) */
  masterInitiative: number | null;
  /** Angriffe aus dem Bogen (nur Besitzer und DM, sonst leer) */
  attacks: BeastAttack[];
}

/** Begleiter holen oder wegschicken */
export const companionJoinSchema = z.object({ joined: z.boolean() });

export interface EncounterSummaryDto {
  id: string;
  storyId: string;
  storyName: string;
  name: string;
  round: number;
  ended: boolean;
  combatantCount: number;
  updatedAt: string;
}

export interface EncounterDto extends EncounterSummaryDto {
  turnCombatantId: string | null;
  mapId: string | null;
  combatants: CombatantDto[];
  /** geplante Ereignisse (nur DM, sonst leer) */
  events: CombatEventDto[];
  /** laufende Rettungswurf-Anforderung */
  saveRequest: SaveRequestDto | null;
  /** letzte Aktion, die der DM zurücknehmen kann */
  undo: CombatUndoDto | null;
  /** Stufenaufstieg der Geschichte: bei Meilensteinen werden keine EP vergeben */
  advancement: Advancement;
  canManage: boolean;
}

/**
 * Zugreihenfolge: höchste Initiative zuerst, ohne Initiative ans Ende, bei Gleichstand alphabetisch.
 * Ein Begleiter mit derselben Initiative wie sein Charakter folgt direkt auf ihn.
 * (Gleiche Reihenfolge wie die Sortierung „Initiative“ in der Ansicht.)
 */
type InOrder = Pick<CombatantDto, 'initiative' | 'name'> & { companion?: Pick<CombatCompanionDto, 'master' | 'masterInitiative'> | null };
export function compareByInitiative(a: InOrder, b: InOrder) {
  const ai = a.initiative ?? Number.NEGATIVE_INFINITY;
  const bi = b.initiative ?? Number.NEGATIVE_INFINITY;
  if (ai !== bi) return bi - ai;
  const follows = (c: InOrder) => !!c.companion && c.initiative !== null && c.companion.masterInitiative === c.initiative;
  const place = (c: InOrder) => (follows(c) ? c.companion!.master : c.name);
  return compareByName({ name: place(a) }, { name: place(b) }) || Number(follows(a)) - Number(follows(b)) || compareByName(a, b);
}

export function compareByName(a: Pick<CombatantDto, 'name'>, b: Pick<CombatantDto, 'name'>) {
  return a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' });
}

// ---------------------------------------------------------------- Kampf-Protokoll

export type CombatLogKind = 'loot' | 'death_save' | 'xp' | 'turn' | 'damage' | 'heal' | 'down' | 'condition_on' | 'condition_off' | 'expired' | 'concentration_check' | 'concentration_lost' | 'concentration_save' | 'wild_shape_ended' | 'initiative' | 'join' | 'leave' | 'end' | 'resume' | 'note' | 'undo' | 'recharge' | 'event' | 'zone_expired';

export interface CombatLogDto {
  id: string;
  round: number;
  kind: CombatLogKind;
  /** Einzelheiten; bei verdeckten Monstern fehlen für Spieler die Zahlen (amount/from/to/dc = null) */
  data: {
    name?: string;
    names?: string[];
    amount?: number | null;
    from?: number | null;
    to?: number | null;
    dc?: number | null;
    condition?: Condition;
    rounds?: number | null;
    note?: string;
    /** Aufladung: Name der Fähigkeit */
    ability?: string;
    /** Zauberfläche ohne Namen: ihre Form */
    shape?: 'sphere' | 'cone' | 'line' | 'cube';
    text?: string;
    author?: string;
    back?: boolean;
    character?: boolean;
    rolls?: InitiativeRoll[];
    awards?: { name: string; xp: number }[];
    roll?: number;
    coins?: Record<string, number>;
    items?: { name: string; qty: number; to?: string }[];
    coinsTo?: string;
    result?: DeathSaveResult;
    successes?: number;
    failures?: number;
    total?: number;
    success?: boolean;
    /** kind = undo: Art der zurückgenommenen Aktion (Einzelheiten stehen in den übrigen Feldern) */
    undone?: CombatLogKind | UndoKind;
  };
  hidden: boolean;
  /** nur der DM sieht den Eintrag */
  secret: boolean;
  createdAt: string;
}

/** Aktionen, die der DM zurücknehmen kann */
export type UndoKind = 'hp' | 'save' | 'turn' | 'edit' | 'add' | 'remove' | 'initiative' | 'deathSave' | 'encounter' | 'award' | 'event';
export interface CombatUndoDto {
  id: string;
  kind: UndoKind;
  name: string;
  /** erster Protokolleintrag der Aktion (für die Beschriftung) */
  entry: Pick<CombatLogDto, 'kind' | 'data' | 'hidden'> | null;
  /** weitere Protokolleinträge derselben Aktion */
  more: number;
}

export const combatNoteSchema = z.object({ text: z.string().trim().min(1).max(500) });
export const combatPublishSchema = z.object({ title: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(20000) });

/** EP nach dem Kampf: Betrag je Charakter (vom DM festgelegt), optional Kampf beenden */
export const xpAwardSchema = z.object({
  awards: z.array(z.object({ characterId: z.string().min(1).max(64), xp: z.number().int().min(0).max(1_000_000) })).min(1).max(MAX_COMBATANTS),
  end: z.boolean().optional().default(false),
});

// ---------------------------------------------------------------- Begegnungsvorlagen

/** eine Monstergruppe einer Vorlage (Werte wie beim Hinzufügen, ohne Initiative) */
export const encounterTemplateGroupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  count: z.number().int().min(1).max(20),
  ac: z.number().int().min(0).max(50).nullable().default(null),
  hpMax: z.number().int().min(0).max(9999),
  initiativeBonus: z.number().int().min(-10).max(20).default(0),
  cr: z.string().max(10).default(''),
  hideStats: z.boolean().default(true),
  hidden: z.boolean().default(false),
  allied: z.boolean().default(false),
  attack: z.string().max(1000).default(''),
  description: z.string().max(5000).default(''),
  damageDice: z.string().max(40).nullable().default(null),
  damageType: z.string().max(20).nullable().default(null),
  tactics: z.string().max(300).default(''),
  legendaryMax: z.number().int().min(0).max(10).default(0),
  resistMax: z.number().int().min(0).max(10).default(0),
  /** fehlt bei älteren Vorlagen: dann aus dem Werteblock */
  abilities: limitedAbilitiesSchema.optional(),
  templateId: z.string().max(64).nullable().default(null),
});
export type EncounterTemplateGroup = z.output<typeof encounterTemplateGroupSchema>;
export const encounterTemplateSaveSchema = z.object({ name: z.string().trim().min(1).max(80) });
export interface EncounterTemplateDto {
  id: string;
  name: string;
  groups: EncounterTemplateGroup[];
  createdAt: string;
}
