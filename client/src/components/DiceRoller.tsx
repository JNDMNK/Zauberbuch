import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { BarChart3, Dices, EyeOff, History, MessageCircle, Minus, Plus, RotateCcw, Trash2, UserRound, Users } from 'lucide-react';
import { ABILITIES, SKILLS, abilityModifier, attackBonus, formatModifier, initiative, savingThrowBonus, skillBonus, spellAttackBonus, type CharacterSheet, type CharacterSummaryDto } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useToast } from '../context/ToastContext';
import { useLiveEvent } from '../hooks/useLiveEvents';
import type { DiceRollDto } from '@zauberbuch/shared';
import { useActiveStory } from '../hooks/useActiveStory';
import { useChat } from './chat/Chat';
import { Modal } from './Modal';
import { DiceStatsView } from './DiceStats';
import { EnterOwn } from './rolls/OwnRoll';

/** Würfel in D&D */
const DICE = [4, 6, 8, 10, 12, 20, 100] as const;
type Die = (typeof DICE)[number];
type Mode = 'normal' | 'advantage' | 'disadvantage';

interface RolledDie {
  sides: Die;
  value: number;
  /** bei Vorteil/Nachteil: der verworfene Wurf */
  dropped?: number;
}
interface RollResult {
  id: number;
  expression: string;
  /** leer = selbst gewürfelt, nur das Gesamtergebnis ist bekannt */
  dice: RolledDie[];
  /** geworfene Würfel, wenn `dice` leer ist (für „nochmal“) */
  pool?: Partial<Record<Die, number>>;
  modifier: number;
  total: number;
  mode: Mode;
  at: number;
  /** Wurf aus dem Charakterbogen, z. B. „Heimlichkeit (Ireena)“ */
  label?: string;
  /** auf dem Server gewürfelt und für die Gruppe bzw. verdeckt für den DM sichtbar */
  shared?: 'public' | 'dm';
  characterId?: string;
}

const HISTORY_KEY = 'zauberbuch.diceHistory';
const MAX_HISTORY = 20;

/** Fairer Zufallswert 1..sides (crypto, ohne Modulo-Verzerrung) */
function rollDie(sides: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / sides) * sides;
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return (buf[0] % sides) + 1;
}

function loadHistory(): RollResult[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const list = raw ? (JSON.parse(raw) as RollResult[]) : [];
    return Array.isArray(list) ? list.slice(0, MAX_HISTORY) : [];
  } catch {
    return [];
  }
}
function saveHistory(list: RollResult[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
  } catch {
    /* privater Modus o. Ä. – Verlauf nur für diese Sitzung */
  }
}

/** Einfache Würfelform je Seitenzahl (Umriss) */
function DieShape({ sides, className = '' }: { sides: Die; className?: string }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' as const };
  const shape =
    sides === 4 ? (
      <path d="M12 2.5 22 20H2z" {...common} />
    ) : sides === 6 ? (
      <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" {...common} />
    ) : sides === 8 ? (
      <path d="M12 2 21 12 12 22 3 12z" {...common} />
    ) : sides === 10 || sides === 100 ? (
      <path d="M12 2 21 10 12 22 3 10z M3 10l9 3.5 9-3.5" {...common} />
    ) : sides === 12 ? (
      <path d="M12 2 20.5 8.2 17.3 18.5H6.7L3.5 8.2z" {...common} />
    ) : (
      <path d="M12 2 20.7 7v10L12 22 3.3 17V7z M12 2v6 M3.3 7 12 8l8.7-1 M12 8l-5 9h10z" {...common} />
    );
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      {shape}
    </svg>
  );
}

/** Vorgabe aus dem Charakterbogen: Würfel, Modifikator und Bezeichnung */
interface CharacterRoll {
  key: string;
  group: 'ability' | 'save' | 'skill' | 'combat';
  label: string;
  pool: Partial<Record<Die, number>>;
  modifier: number;
}

/** Schadensangabe wie „1W8 + 3“, „2d6+1“ oder „1W10“ in Würfel und Modifikator zerlegen (sonst null) */
export function parseDamage(text: string): { pool: Partial<Record<Die, number>>; modifier: number } | null {
  const src = text.replace(/−/g, '-');
  const pool: Partial<Record<Die, number>> = {};
  let found = false;
  for (const m of src.matchAll(/(\d*)\s*[WwDd]\s*(\d+)/g)) {
    const sides = Number(m[2]) as Die;
    if (!(DICE as readonly number[]).includes(sides)) return null;
    pool[sides] = Math.min(20, (pool[sides] ?? 0) + (Number(m[1]) || 1));
    found = true;
  }
  if (!found) return null;
  let modifier = 0;
  for (const m of src.replace(/(\d*)\s*[WwDd]\s*(\d+)/g, '').matchAll(/([+-])\s*(\d+)/g)) modifier += (m[1] === '-' ? -1 : 1) * Number(m[2]);
  return { pool, modifier: Math.max(-30, Math.min(30, modifier)) };
}

function characterRolls(t: (k: string, o?: Record<string, unknown>) => string, sheet: CharacterSheet): CharacterRoll[] {
  const list: CharacterRoll[] = [];
  for (const a of ABILITIES) list.push({ key: `ability.${a}`, group: 'ability', label: t(`sheet.ability.${a}`), pool: { 20: 1 }, modifier: abilityModifier(sheet.abilities[a]) });
  for (const a of ABILITIES) list.push({ key: `save.${a}`, group: 'save', label: t('dice.saveOf', { ability: t(`sheet.ability.${a}`) }), pool: { 20: 1 }, modifier: savingThrowBonus(sheet, a) });
  for (const [k] of SKILLS) list.push({ key: `skill.${k}`, group: 'skill', label: t(`sheet.skill.${k}`), pool: { 20: 1 }, modifier: skillBonus(sheet, k) });
  list.push({ key: 'initiative', group: 'combat', label: t('sheet.initiative'), pool: { 20: 1 }, modifier: initiative(sheet) });
  sheet.attacks.forEach((atk, i) => {
    if (!atk.name.trim()) return;
    list.push({ key: `attack.${i}`, group: 'combat', label: t('dice.attackOf', { name: atk.name.trim() }), pool: { 20: 1 }, modifier: attackBonus(sheet, atk) });
    const dmg = parseDamage(atk.damage);
    if (dmg) list.push({ key: `damage.${i}`, group: 'combat', label: t('dice.damageOf', { name: atk.name.trim() }), pool: dmg.pool, modifier: dmg.modifier });
  });
  const spell = spellAttackBonus(sheet);
  if (spell !== null) list.push({ key: 'spellAttack', group: 'combat', label: t('sheet.spellAttack'), pool: { 20: 1 }, modifier: spell });
  for (const r of list) r.modifier = Math.max(-30, Math.min(30, r.modifier));
  return list;
}

/**
 * Bei aktiver Geschichte: eigene Charaktere dieser Geschichte und ihre Würfe (Attribute, Rettungswürfe,
 * Fertigkeiten, Initiative, Angriffe/Schaden, Zauberangriff) als Vorgabe für den Würfelbecher.
 */
function CharacterRollPicker({ value, onPick }: { value: string; onPick: (roll: CharacterRoll | null, character: { id: string; name: string } | null) => void }) {
  const { t } = useTranslation();
  const { story } = useActiveStory();
  const [chars, setChars] = useState<CharacterSummaryDto[]>([]);
  const [charId, setCharId] = useState('');
  const [sheet, setSheet] = useState<CharacterSheet | null>(null);

  useEffect(() => {
    setChars([]);
    setCharId('');
    if (!story) return;
    let alive = true;
    api.characters().then(
      (r) => {
        if (!alive) return;
        const seen = new Set<string>();
        const list = [...r.characters, ...r.shared].filter((c) => c.story?.id === story.id && !seen.has(c.id) && seen.add(c.id));
        setChars(list);
        try {
          const last = localStorage.getItem('zauberbuch.diceCharacter');
          setCharId(list.find((c) => c.id === last)?.id ?? list[0]?.id ?? '');
        } catch {
          setCharId(list[0]?.id ?? '');
        }
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [story]);

  useEffect(() => {
    setSheet(null);
    if (!charId) return;
    let alive = true;
    api.character(charId).then((r) => alive && setSheet(r.character.data), () => undefined);
    try {
      localStorage.setItem('zauberbuch.diceCharacter', charId);
    } catch {
      /* egal */
    }
    return () => {
      alive = false;
    };
  }, [charId]);

  const rolls = useMemo(() => (sheet ? characterRolls(t, sheet) : []), [sheet, t]);
  if (!story || chars.length === 0) return null;
  const character = chars.find((c) => c.id === charId);
  const groups: CharacterRoll['group'][] = ['combat', 'ability', 'save', 'skill'];
  return (
    <div className="space-y-1.5 rounded-lg border border-parchment-400/70 bg-parchment-100/60 p-2.5 dark:border-night-700 dark:bg-night-900/40">
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <UserRound className="h-4 w-4" />
        {t('dice.fromCharacter', { story: story.name })}
      </p>
      <div className="flex flex-wrap gap-2">
        {chars.length > 1 && (
          <select className="input !w-auto min-w-0 flex-1 !py-1.5 text-sm" value={charId} onChange={(e) => (setCharId(e.target.value), onPick(null, null))} aria-label={t('dice.character')}>
            {chars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name || '—'}
              </option>
            ))}
          </select>
        )}
        <select
          className="input !w-auto min-w-0 flex-[2] !py-1.5 text-sm"
          value={value}
          disabled={!sheet}
          onChange={(e) => {
            const r = rolls.find((x) => x.key === e.target.value) ?? null;
            onPick(r, r && character ? { id: character.id, name: character.name } : null);
          }}
          aria-label={t('dice.check')}
        >
          <option value="">{sheet ? t('dice.checkPlaceholder', { name: character?.name || '—' }) : t('common.loading')}</option>
          {groups.map((g) => {
            const items = rolls.filter((r) => r.group === g);
            if (!items.length) return null;
            return (
              <optgroup key={g} label={t(`dice.group.${g}`)}>
                {items.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label} ({r.key.startsWith('damage.') ? Object.entries(r.pool).map(([d, n]) => `${n}${t('dice.prefix')}${d}`).join(' + ') + (r.modifier ? ` ${formatModifier(r.modifier)}` : '') : formatModifier(r.modifier)})
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </div>
    </div>
  );
}

/**
 * Würfel-Knopf in der Kopfzeile: öffnet den Würfelbecher mit W4, W6, W8, W10, W12, W20 und W100, Anzahl je Würfel,
 * Modifikator, Vorteil/Nachteil für W20 und einem Verlauf der letzten Würfe (nur in diesem Browser gespeichert).
 */
export function DiceRoller() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-icon" onClick={() => setOpen(true)} aria-label={t('dice.open')} title={t('dice.open')}>
        <Dices className="h-5 w-5" />
      </button>
      {/* Portal: die Kopfzeile (backdrop-blur) würde fixierte Dialoge sonst auf ihre Höhe begrenzen */}
      {open && createPortal(<DiceDialog onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function DiceDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const W = t('dice.prefix');
  const [pool, setPool] = useState<Record<Die, number>>(() => Object.fromEntries(DICE.map((d) => [d, d === 20 ? 1 : 0])) as Record<Die, number>);
  const [modifier, setModifier] = useState(0);
  const [mode, setMode] = useState<Mode>('normal');
  const [result, setResult] = useState<RollResult | null>(null);
  const [rolling, setRolling] = useState<RolledDie[] | null>(null);
  const [history, setHistory] = useState<RollResult[]>(loadHistory);
  const timer = useRef<number | null>(null);
  const chat = useChat();
  /** gewählter Wurf aus dem Charakterbogen (wird bei Handänderung verworfen) */
  const [picked, setPicked] = useState<{ key: string; label: string; characterId: string } | null>(null);
  const toast = useToast();
  const { story } = useActiveStory();
  // Bei aktiver Geschichte: nur für mich (im Browser), für die Gruppe oder verdeckt für den DM (auf dem Server)
  const [target, setTargetState] = useState<'self' | 'public' | 'dm'>(() => {
    try {
      return (localStorage.getItem('zauberbuch.diceTarget') as 'self' | 'public' | 'dm' | null) ?? 'public';
    } catch {
      return 'public';
    }
  });
  const setTarget = (v: 'self' | 'public' | 'dm') => {
    setTargetState(v);
    try {
      localStorage.setItem('zauberbuch.diceTarget', v);
    } catch {
      /* egal */
    }
  };
  const shared = story && target !== 'self' ? target : null;
  useEffect(() => () => void (timer.current && window.clearInterval(timer.current)), []);

  const count = DICE.reduce((n, d) => n + pool[d], 0);
  const describe = (p: Record<Die, number>, mod: number, m: Mode) => {
    const parts = DICE.filter((d) => p[d] > 0).map((d) => `${p[d]}${W}${d}`);
    let text = parts.join(' + ');
    if (mod) text += ` ${mod > 0 ? '+' : '−'} ${Math.abs(mod)}`;
    if (m !== 'normal' && p[20] > 0) text += ` (${t(`dice.${m}`)})`;
    return text || '–';
  };
  const add = (d: Die, delta: number) => {
    setPicked(null);
    setPool((p) => ({ ...p, [d]: Math.max(0, Math.min(20, p[d] + delta)) }));
    if (d === 20 && delta < 0 && pool[20] <= 1) setMode('normal');
  };
  const pick = (r: CharacterRoll | null, character: { id: string; name: string } | null) => {
    if (!r || !character) return setPicked(null);
    const p = Object.fromEntries(DICE.map((d) => [d, r.pool[d] ?? 0])) as Record<Die, number>;
    setPool(p);
    setModifier(r.modifier);
    if (!p[20]) setMode('normal');
    setPicked({ key: r.key, label: `${r.label} (${character.name || '—'})`, characterId: character.id });
  };
  const clear = () => {
    setPicked(null);
    // zurück zum Ausgangszustand: ein W20, damit Vorteil/Nachteil sofort wählbar bleibt
    setPool(Object.fromEntries(DICE.map((d) => [d, d === 20 ? 1 : 0])) as Record<Die, number>);
    setModifier(0);
    setMode('normal');
  };

  const roll = (p = pool, mod = modifier, m = mode, tag: { label?: string; characterId?: string } = picked ?? {}, own?: number) => {
    const n = DICE.reduce((s, d) => s + p[d], 0);
    if (n === 0 || rolling) return;
    const dice: RolledDie[] = [];
    for (const d of DICE)
      for (let i = 0; i < p[d]; i++) {
        if (d === 20 && m !== 'normal') {
          const a = rollDie(20);
          const b = rollDie(20);
          const keep = m === 'advantage' ? Math.max(a, b) : Math.min(a, b);
          dice.push({ sides: 20, value: keep, dropped: keep === a ? b : a });
        } else dice.push({ sides: d, value: rollDie(d) });
      }
    if (own !== undefined) dice.length = 0;
    let final: RollResult = { id: Date.now(), expression: describe(p, mod, m), dice, modifier: mod, total: own ?? dice.reduce((s, x) => s + x.value, 0) + mod, ...(own !== undefined && { pool: p }), mode: m, at: Date.now(), label: tag.label, characterId: tag.characterId };
    // Für die Gruppe/verdeckt: der Server würfelt (nicht fälschbar); die Animation läuft währenddessen
    const server = shared && story ? api.serverRoll(story.id, { pool: Object.fromEntries(DICE.filter((d) => p[d] > 0).map((d) => [String(d), p[d]])), modifier: mod, mode: m, label: tag.label ?? '', visibility: shared, ...(own !== undefined && { own }) }) : null;
    // kurze „Roll“-Animation, dann Ergebnis (bei reduzierter Bewegung sofort)
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const finish = async () => {
      if (server) {
        try {
          const r = (await server).roll;
          final = { ...final, dice: r.dice.map((x) => ({ sides: x.sides as Die, value: x.value, dropped: x.dropped })), total: r.total, shared: r.visibility };
        } catch (err) {
          setRolling(null);
          toast.error(errorMessage(t, err));
          return;
        }
      }
      setRolling(null);
      setResult(final);
      setHistory((h) => {
        const next = [final, ...h].slice(0, MAX_HISTORY);
        saveHistory(next);
        return next;
      });
    };
    if (reduced || own !== undefined) return void finish();
    let ticks = 0;
    setRolling(dice.map((x) => ({ sides: x.sides, value: rollDie(x.sides) })));
    timer.current = window.setInterval(() => {
      ticks++;
      setRolling(dice.map((x) => ({ sides: x.sides, value: rollDie(x.sides) })));
      if (ticks >= 6) {
        window.clearInterval(timer.current!);
        timer.current = null;
        void finish();
      }
    }, 60);
  };

  /** Wurf aus dem Verlauf wiederholen */
  const repeat = (r: RollResult) => {
    const p = Object.fromEntries(DICE.map((d) => [d, r.pool?.[d] ?? r.dice.filter((x) => x.sides === d).length])) as Record<Die, number>;
    setPool(p);
    setModifier(r.modifier);
    setMode(r.mode);
    setPicked(null);
    roll(p, r.modifier, r.mode, { label: r.label, characterId: r.characterId });
  };

  const shown = rolling ?? result?.dice ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      size="max-w-lg"
      title={
        <span className="flex items-center gap-2">
          <Dices className="h-5 w-5" />
          {t('dice.title')}
        </span>
      }
    >
      <div className="space-y-4" onKeyDown={(e) => e.key === 'Enter' && !['BUTTON', 'SELECT'].includes((e.target as HTMLElement).tagName) && roll()}>
        <CharacterRollPicker value={picked?.key ?? ''} onPick={pick} />

        {/* Würfel wählen */}
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {DICE.map((d) => (
            <div key={d} className="relative">
              <button
                type="button"
                onClick={() => add(d, 1)}
                className={`flex w-full flex-col items-center rounded-lg border px-1 py-2 transition ${
                  pool[d] > 0
                    ? 'border-parchment-800 bg-parchment-200 dark:border-parchment-300 dark:bg-night-700'
                    : 'border-parchment-400 bg-parchment-50 hover:border-parchment-700 dark:border-night-700 dark:bg-night-800'
                }`}
                aria-label={t('dice.add', { die: `${W}${d}` })}
              >
                <DieShape sides={d} className="h-8 w-8 text-parchment-800 dark:text-parchment-200" />
                <span className="font-display text-sm font-bold">
                  {W}
                  {d}
                </span>
              </button>
              {pool[d] > 0 && (
                <>
                  <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-[1.25rem] place-items-center rounded-full bg-parchment-800 px-1 text-xs font-bold text-parchment-50 dark:bg-parchment-300 dark:text-night-900">
                    {pool[d]}
                  </span>
                  <button
                    type="button"
                    onClick={() => add(d, -1)}
                    className="absolute -left-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border border-parchment-500 bg-parchment-50 dark:border-night-700 dark:bg-night-800"
                    aria-label={t('dice.remove', { die: `${W}${d}` })}
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>

        {/* Modifikator, Vorteil/Nachteil */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <span className="text-sm font-semibold">{t('dice.modifier')}</span>
            <button type="button" className="btn-icon !p-1" onClick={() => (setPicked(null), setModifier((m) => Math.max(-30, m - 1)))} aria-label={t('dice.modifierMinus')}>
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-8 text-center font-bold tabular-nums">{modifier > 0 ? `+${modifier}` : modifier}</span>
            <button type="button" className="btn-icon !p-1" onClick={() => (setPicked(null), setModifier((m) => Math.min(30, m + 1)))} aria-label={t('dice.modifierPlus')}>
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('dice.mode')}>
            {(['normal', 'advantage', 'disadvantage'] as Mode[]).map((m) => (
              <label key={m} className="chip-check !py-0.5">
                <input
                  type="radio"
                  name="dice-mode"
                  checked={mode === m}
                  onChange={() => {
                    setMode(m);
                    // Vorteil/Nachteil gilt für den W20 – fehlt er, wird einer hinzugefügt
                    if (m !== 'normal' && pool[20] === 0) setPool((p) => ({ ...p, 20: 1 }));
                  }}
                />
                {t(`dice.${m}`)}
              </label>
            ))}
          </div>
        </div>

        {/* Ausdruck + Würfeln */}
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate rounded-md bg-parchment-200/60 px-3 py-2 font-display font-bold dark:bg-night-900/60" aria-live="polite">
            {picked && <span className="mr-1.5 font-normal italic">{picked.label}:</span>}
            {describe(pool, modifier, mode)}
          </p>
          <button type="button" className="btn-icon" onClick={clear} title={t('dice.clear')} aria-label={t('dice.clear')}>
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
        {story && (
          <div className="flex flex-wrap items-center gap-1.5 text-sm" role="radiogroup" aria-label={t('dice.target')}>
            {(['self', 'public', 'dm'] as const).map((v) => (
              <label key={v} className="chip-check !py-0.5">
                <input type="radio" name="dice-target" checked={target === v} onChange={() => setTarget(v)} />
                {t(`dice.targets.${v}`)}
              </label>
            ))}
          </div>
        )}
        <button type="button" className="btn-primary w-full !py-3 text-lg" onClick={() => roll()} disabled={count === 0 || !!rolling}>
          <Dices className={`h-5 w-5 ${rolling ? 'animate-spin' : ''}`} />
          {t('dice.roll')}
        </button>
        <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
          <span>{t('rolls.ownLabel')}</span>
          <EnterOwn size="md" busy={count === 0 || !!rolling} max={999} onEnter={(own) => roll(pool, modifier, mode, picked ?? {}, own)} />
        </div>

        {/* Ergebnis */}
        {(rolling || result) && (
          <div className="rounded-xl border border-parchment-400/70 bg-parchment-50 p-4 text-center dark:border-night-700 dark:bg-night-800" aria-live="polite">
            {!rolling && result?.label && <p className="mb-1 text-sm font-semibold italic">{result.label}</p>}
            {!rolling && result?.shared && (
              <p className="mb-1 flex items-center justify-center gap-1 text-xs text-parchment-700 dark:text-parchment-400">
                {result.shared === 'dm' ? <EyeOff className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5" />}
                {t(result.shared === 'dm' ? 'dice.sharedDm' : 'dice.sharedPublic')}
              </p>
            )}
            <div className={`font-display text-5xl font-bold tabular-nums ${rolling ? 'opacity-40' : ''}`}>{rolling ? '…' : result!.total}</div>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {shown.map((x, i) => {
                const crit = !rolling && x.sides === 20 && x.value === 20;
                const fail = !rolling && x.sides === 20 && x.value === 1;
                return (
                  <span
                    key={i}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-sm tabular-nums ${
                      crit
                        ? 'border-emerald-600 bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                        : fail
                          ? 'border-red-600 bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200'
                          : 'border-parchment-400 dark:border-night-700'
                    }`}
                    title={`${W}${x.sides}`}
                  >
                    <DieShape sides={x.sides} className="h-4 w-4 opacity-70" />
                    <strong>{x.value}</strong>
                    {x.dropped !== undefined && !rolling && <s className="opacity-50">{x.dropped}</s>}
                  </span>
                );
              })}
              {!rolling && result?.dice.length === 0 && <span className="text-sm text-parchment-700 dark:text-parchment-400">{`${result.expression} (${t('rolls.manual')})`}</span>}
              {!rolling && result && result.dice.length > 0 && result.modifier !== 0 && (
                <span className="inline-flex items-center rounded-md border border-dashed border-parchment-400 px-2 py-1 text-sm tabular-nums dark:border-night-700">
                  {result.modifier > 0 ? `+${result.modifier}` : `−${Math.abs(result.modifier)}`}
                </span>
              )}
            </div>
            {!rolling && result?.dice.some((x) => x.sides === 20 && x.value === 20) && <p className="mt-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">{t('dice.natural20')}</p>}
            {!rolling && result?.dice.some((x) => x.sides === 20 && x.value === 1) && <p className="mt-2 text-sm font-semibold text-red-800 dark:text-red-300">{t('dice.natural1')}</p>}
            {!rolling && result && chat && (
              <button
                type="button"
                className="btn-secondary mt-3 !py-1 text-sm"
                onClick={() => {
                  chat.shareDice({ expression: (result.label ? `${result.label}: ${result.expression}` : result.expression).slice(0, 120), total: result.total, modifier: result.modifier, mode: result.mode, dice: result.dice }, result.characterId);
                  onClose();
                }}
              >
                <MessageCircle className="h-4 w-4" />
                {t('chat.shareDice')}
              </button>
            )}
          </div>
        )}

        {story && <GroupRolls storyId={story.id} lastOwnId={result?.id ?? 0} />}

        {/* Verlauf */}
        {history.length > 0 && (
          <section className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h3 className="flex flex-1 items-center gap-1.5 font-display font-bold">
                <History className="h-4 w-4" />
                {t('dice.history')}
              </h3>
              <button type="button" className="btn-icon !p-1" onClick={() => (setHistory([]), saveHistory([]))} title={t('dice.clearHistory')} aria-label={t('dice.clearHistory')}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <ul className="max-h-48 divide-y divide-parchment-300/70 overflow-y-auto text-sm dark:divide-night-700">
              {history.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 py-1.5 text-left hover:bg-parchment-200/50 dark:hover:bg-night-700/50"
                    onClick={() => repeat(r)}
                    title={t('dice.repeat')}
                  >
                    <span className="w-10 shrink-0 text-right font-display text-lg font-bold tabular-nums">{r.total}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {r.label && <span className="mr-1 italic">{r.label}:</span>}
                      {r.expression}
                      {r.dice.length === 0 && ` (${t('rolls.manual')})`}
                    </span>
                    <span className="shrink-0 text-xs text-parchment-700 dark:text-parchment-400">{new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}

/** Würfe der Gruppe (gemeinsamer Verlauf der aktiven Geschichte), live aktualisiert */
function GroupRolls({ storyId, lastOwnId }: { storyId: string; lastOwnId: number }) {
  const { t, i18n } = useTranslation();
  const [rolls, setRolls] = useState<DiceRollDto[] | null>(null);
  const [showStats, setShowStats] = useState(false);
  const load = () => {
    api.diceLog(storyId).then((r) => setRolls(r.rolls), () => setRolls([]));
  };
  useEffect(load, [storyId, lastOwnId]); // eslint-disable-line react-hooks/exhaustive-deps
  useLiveEvent((e) => e.type === 'dice' && e.storyId === storyId, load);
  if (!rolls || rolls.length === 0) return null;
  return (
    <section className="space-y-1.5">
      <h3 className="flex items-center gap-1.5 font-display font-bold">
        <Users className="h-4 w-4" />
        <span className="flex-1">{t('dice.groupRolls')}</span>
        <button type="button" className={`btn-ghost !px-2 !py-0.5 text-xs ${showStats ? 'bg-parchment-200 dark:bg-night-700' : ''}`} aria-pressed={showStats} onClick={() => setShowStats((v) => !v)}>
          <BarChart3 className="h-3.5 w-3.5" />
          {t('diceStats.title')}
        </button>
      </h3>
      {showStats ? <DiceStatsView storyId={storyId} /> : (
      <ul className="max-h-56 divide-y divide-parchment-300/70 overflow-y-auto text-sm dark:divide-night-700">
        {rolls.slice(0, 30).map((r) => {
          const crit = r.dice.some((d) => d.sides === 20 && d.value === 20);
          const fumble = r.dice.some((d) => d.sides === 20 && d.value === 1);
          return (
            <li key={r.id} className="flex items-center gap-2 py-1.5" title={r.dice.map((d) => `W${d.sides}: ${d.value}${d.dropped !== undefined ? ` (${d.dropped})` : ''}`).join(', ')}>
              <span className={`w-10 shrink-0 text-right font-display text-lg font-bold tabular-nums ${crit ? 'text-emerald-700 dark:text-emerald-400' : fumble ? 'text-red-700 dark:text-red-400' : ''}`}>{r.total}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  <span className="font-semibold">{r.characterName || r.user.username}</span>
                  {r.label && <span className="italic"> · {r.label}</span>}
                </span>
                <span className="block truncate text-xs text-parchment-700 dark:text-parchment-400">
                  {r.expression}
                  {r.mode !== 'normal' && ` (${t(`dice.${r.mode}`)})`}
                  {r.dice.length === 0 && ` · ${t('rolls.manual')}`}
                </span>
              </span>
              {r.visibility === 'dm' && <EyeOff className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-label={t('dice.hiddenRoll')} />}
              <span className="shrink-0 text-xs text-parchment-700 dark:text-parchment-400">{new Date(r.createdAt).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })}</span>
            </li>
          );
        })}
      </ul>
      )}
    </section>
  );
}
