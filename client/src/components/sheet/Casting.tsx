import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Brain, Crosshair, Sparkles, X } from 'lucide-react';
import { abilityModifier, cantripMultiplier, castSpell, concentrationDc, durationHours, formatModifier, freeSlots, lowestFreeSlot, spellAttackBonus, spellAttackKind, spellDamageRoll, spellSaveDc, type SheetSpell, type SpellDto } from '@zauberbuch/shared';
import { api, type SpellNameDto } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { asLocale, resolveText } from '../../lib/spellText';
import { Spinner } from '../ui';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { useSheet } from './SheetContext';
import { effectTime } from '../../lib/effectTime';
import { OwnField, ownOk, parseOwn } from '../rolls/OwnRoll';

export type RollMode = 'normal' | 'advantage' | 'disadvantage';
export interface RollOut {
  label: string;
  expression: string;
  total: number;
  dice: { sides: number; value: number; dropped?: number }[];
  modifier: number;
}

/** Fairer Würfel 1..sides */
function die(sides: number) {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / sides) * sides;
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return (buf[0] % sides) + 1;
}

/** Würfeln: in einer Geschichte auf dem Server (gemeinsamer Würfelverlauf), sonst im Browser; `own` = selbst gewürfeltes Gesamtergebnis */
export async function roll(storyId: string | null, pool: Record<string, number>, modifier: number, mode: RollMode, label: string, characterName: string, own?: number): Promise<RollOut> {
  if (storyId) {
    const r = (await api.serverRoll(storyId, { pool: pool as Record<'4' | '6' | '8' | '10' | '12' | '20' | '100', number>, modifier, mode, label, characterName, visibility: 'public', ...(own !== undefined && { own }) })).roll;
    return { label, expression: r.expression, total: r.total, dice: r.dice, modifier: r.modifier };
  }
  const dice: RollOut['dice'] = [];
  for (const [s, n] of Object.entries(pool)) {
    const sides = Number(s);
    for (let k = 0; k < n; k++) {
      if (sides === 20 && mode !== 'normal') {
        const a = die(20);
        const b = die(20);
        const keep = mode === 'advantage' ? Math.max(a, b) : Math.min(a, b);
        dice.push({ sides, value: keep, dropped: keep === a ? b : a });
      } else dice.push({ sides, value: die(sides) });
    }
  }
  const expression = Object.entries(pool).map(([s, n]) => `${n}d${s}`).join(' + ') + (modifier ? (modifier > 0 ? ` + ${modifier}` : ` − ${Math.abs(modifier)}`) : '');
  if (own !== undefined) return { label, expression, total: own, dice: [], modifier };
  return { label, expression, total: dice.reduce((n, d) => n + d.value, 0) + modifier, dice, modifier };
}

/**
 * Zauber wirken: Platz wählen (oder Ritual), verbraucht den Platz, setzt bei Konzentrationszaubern die Konzentration
 * und würfelt bei Zauberangriffen gleich Angriff und Schaden (in einer Geschichte im gemeinsamen Würfelverlauf).
 */
export function CastDialog({ spell, info, onClose, onDone }: { spell: SheetSpell; info: SpellNameDto | null; onClose: () => void; /** Zauber gewirkt (Zeitaufwand, falls bekannt) */ onDone?: (castingTime: SpellDto['castingTime'] | null) => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { sheet, set, storyId, characterId, readOnly } = useSheet();
  const [full, setFull] = useState<SpellDto | null>(null);
  useEffect(() => {
    if (spell.slug) api.spell(spell.slug).then((r) => setFull(r.spell), () => undefined);
  }, [spell.slug]);
  const free = freeSlots(sheet);
  const cantrip = spell.level === 0;
  const isConcentration = full?.concentration ?? info?.concentration ?? false;
  const [concentration, setConcentration] = useState(true);
  const [ritual, setRitual] = useState(false);
  const [slot, setSlot] = useState<number | null>(cantrip ? null : lowestFreeSlot(sheet, spell.level));
  const current = sheet.spellcasting.concentration;
  // lange Zauber (ab 1 Stunde, ohne Konzentration) als laufenden Effekt merken; die Zeit läuft im Kampagnenkalender
  const hours = full && !full.concentration ? durationHours(full.translations.de?.durationText, full.translations.en?.durationText, full.duration) : null;
  const canTrackEffect = hours !== null && !!characterId && !!storyId && !readOnly;
  const [trackEffect, setTrackEffect] = useState(true);
  const useSlot = !cantrip && !ritual;
  const canCast = !useSlot || slot !== null;

  // Angriff/Schaden aus der Zauberbibliothek
  const text = full ? resolveText(full, asLocale(i18n.language)).t : null;
  const attackKind = full ? spellAttackKind([full.translations.de?.description, full.translations.en?.description]) : null;
  const damage = full?.damage ?? null;
  const mentionsSave = full ? /rettungswurf|saving throw/i.test(`${full.translations.de?.description ?? ''}\n${full.translations.en?.description ?? ''}`) : false;
  const healing = damage?.type === 'healing';
  const [rollAttack, setRollAttack] = useState(true);
  const [rollDamage, setRollDamage] = useState<boolean | null>(null);
  const doDamage = rollDamage ?? attackKind !== null;
  const [mode, setMode] = useState<RollMode>('normal');
  // selbst gewürfelte Gesamtergebnisse; leer = die App würfelt
  const [ownAttack, setOwnAttack] = useState('');
  const [ownDamage, setOwnDamage] = useState('');
  const ownValid = ownOk(ownAttack) && ownOk(ownDamage, 0);
  const [results, setResults] = useState<RollOut[] | null>(null);
  const [busy, setBusy] = useState(false);
  const atk = spellAttackBonus(sheet) ?? 0;
  const abilityMod = sheet.spellcasting.ability === 'none' ? 0 : abilityModifier(sheet.abilities[sheet.spellcasting.ability]);
  const charName = sheet.identity.name || '';
  const preview = damage ? spellDamageRoll({ dice: damage.dice, level: spell.level, slotLevel: useSlot ? slot : spell.level, characterLevel: sheet.identity.level, abilityMod, higherLevels: text?.higherLevels }) : null;

  const cast = async () => {
    const conc = isConcentration && concentration;
    const r = castSpell(sheet, { name: spell.name, slug: spell.slug, level: spell.level, slotLevel: useSlot ? slot : null, concentration: conc });
    if ('error' in r) {
      toast.error(t(`cast.error.${r.error}`));
      return;
    }
    if (useSlot) set(['spellcasting', 'slots'], r.sheet.spellcasting.slots);
    if (conc) set(['spellcasting', 'concentration'], r.sheet.spellcasting.concentration);
    const parts = [useSlot && slot ? t('cast.usedSlot', { level: slot }) : ritual ? t('cast.asRitual') : '', conc ? t('cast.concentrating') : '', r.endedConcentration ? t('cast.endedOther', { name: r.endedConcentration }) : ''].filter(Boolean);
    toast.success(`${t('cast.done', { name: spell.name })}${parts.length ? ` – ${parts.join(' · ')}` : ''}`);
    if (canTrackEffect && trackEffect) api.addEffect(characterId!, { name: spell.name, hours }).catch((err) => toast.error(errorMessage(t, err)));
    onDone?.(full?.castingTime ?? null);
    const wantAttack = attackKind !== null && rollAttack;
    if (!wantAttack && !(damage && doDamage)) return onClose();
    // Würfeln – der Dialog bleibt mit den Ergebnissen offen
    setBusy(true);
    try {
      const out: RollOut[] = [];
      let crit = false;
      let hit = true;
      if (wantAttack) {
        const a = await roll(storyId, { '20': 1 }, atk, mode, `${spell.name} – ${t(attackKind === 'ranged' ? 'cast.rangedAttack' : 'cast.meleeAttack')}`, charName, parseOwn(ownAttack) ?? undefined);
        const nat = a.dice.find((d) => d.sides === 20)?.value;
        crit = nat === 20;
        hit = nat !== 1;
        out.push(a);
      }
      if (damage && doDamage && hit) {
        const d = spellDamageRoll({ dice: damage.dice, level: spell.level, slotLevel: useSlot ? slot : spell.level, characterLevel: sheet.identity.level, abilityMod, higherLevels: text?.higherLevels, crit });
        if (d) out.push(await roll(storyId, d.pool, d.modifier, 'normal', `${spell.name} – ${healing ? t('cast.healing') : `${t('cast.damage')} (${t(`damageType.${damage.type}`, { defaultValue: damage.type })})`}${crit ? ` – ${t('cast.crit')}` : ''}`, charName, parseOwn(ownDamage, 0) ?? undefined));
      }
      setResults(out);
    } catch (err) {
      toast.error(errorMessage(t, err));
      onClose();
    } finally {
      setBusy(false);
    }
  };

  if (results) {
    const nat = results[0]?.dice.find((d) => d.sides === 20)?.value;
    return (
      <Modal open onClose={onClose} title={t('cast.title', { name: spell.name })} size="max-w-md">
        <div className="space-y-3" aria-live="polite">
          <RollResultCards results={results} />
          {nat === 20 && <p className="font-semibold text-emerald-800 dark:text-emerald-300">{t('cast.critHint')}</p>}
          {nat === 1 && <p className="font-semibold text-red-800 dark:text-red-300">{t('cast.fumble')}</p>}
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t(storyId ? 'cast.rolledShared' : 'cast.rolledLocal')}</p>
          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title={t('cast.title', { name: spell.name })} size="max-w-md">
      <div className="space-y-4">
        {!cantrip && (
          <fieldset>
            <legend className="label">{t('cast.slot')}</legend>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: 10 - Math.max(1, spell.level) }, (_, i) => Math.max(1, spell.level) + i)
                .filter((l) => sheet.spellcasting.slots[l - 1].total > 0)
                .map((l) => (
                  <label key={l} className={`chip-check ${free[l - 1] === 0 ? 'opacity-50' : ''}`}>
                    <input type="radio" name="cast-slot" disabled={ritual || free[l - 1] === 0} checked={!ritual && slot === l} onChange={() => setSlot(l)} />
                    {t('cast.slotLevel', { level: l })}
                    <span className="text-xs opacity-75">({t('cast.free', { count: free[l - 1] })})</span>
                  </label>
                ))}
            </div>
            {lowestFreeSlot(sheet, spell.level) === null && !ritual && <p className="mt-2 text-sm font-semibold text-red-800 dark:text-red-300">{t('cast.noSlots')}</p>}
            {slot !== null && slot > spell.level && !ritual && <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">{t('cast.upcast', { level: slot })}</p>}
          </fieldset>
        )}
        {(full?.ritual ?? info?.ritual) && !cantrip && (
          <label className="chip-check chip-check-block">
            <input type="checkbox" checked={ritual} onChange={(e) => setRitual(e.target.checked)} />
            <span>
              {t('cast.ritual')}
              <span className="block text-xs opacity-75">{t('cast.ritualHint')}</span>
            </span>
          </label>
        )}
        {isConcentration && (
          <label className="chip-check chip-check-block">
            <input type="checkbox" checked={concentration} onChange={(e) => setConcentration(e.target.checked)} />
            <span>
              {t('cast.concentration')}
              <span className="block text-xs opacity-75">{t('cast.concentrationKnown')}</span>
            </span>
          </label>
        )}
        {canTrackEffect && (
          <label className="chip-check chip-check-block">
            <input type="checkbox" checked={trackEffect} onChange={(e) => setTrackEffect(e.target.checked)} />
            <span>
              {t('effects.track', { time: effectTime(t, hours!) })}
              <span className="block text-xs opacity-75">{t('effects.trackHint')}</span>
            </span>
          </label>
        )}
        {isConcentration && concentration && current?.name && <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">{t('cast.replaces', { name: current.name })}</p>}
        {attackKind && (
          <div className="space-y-2 rounded-lg border border-parchment-400/60 p-3 dark:border-night-700">
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={rollAttack} onChange={(e) => setRollAttack(e.target.checked)} />
              <Crosshair className="h-4 w-4" />
              {t(attackKind === 'ranged' ? 'cast.rollRanged' : 'cast.rollMelee', { bonus: formatModifier(atk) })}
            </label>
            {rollAttack && (
              <div className="flex flex-wrap gap-1.5 pl-6" role="radiogroup" aria-label={t('cast.mode')}>
                {(['normal', 'advantage', 'disadvantage'] as const).map((m) => (
                  <label key={m} className="chip-check !px-2.5 !py-0.5 text-sm">
                    <input type="radio" name="cast-mode" checked={mode === m} onChange={() => setMode(m)} />
                    {t(`cast.modes.${m}`)}
                  </label>
                ))}
              </div>
            )}
            {rollAttack && <OwnField label={t('rolls.ownAttack')} value={ownAttack} onChange={setOwnAttack} />}
          </div>
        )}
        {damage && preview && (
          <label className="chip-check chip-check-block">
            <input type="checkbox" checked={doDamage} onChange={(e) => setRollDamage(e.target.checked)} />
            <span>
              {healing ? t('cast.rollHealing', { dice: preview.expression }) : t('cast.rollDamage', { dice: preview.expression, type: t(`damageType.${damage.type}`, { defaultValue: damage.type }) })}
              <span className="block text-xs opacity-75">
                {[preview.upcast ? t('cast.upcastDice', { dice: `${preview.upcast.count}d${preview.upcast.sides}` }) : '', cantrip && cantripMultiplier(sheet.identity.level) > 1 ? t('cast.cantripScaling', { level: sheet.identity.level }) : '', attackKind ? t('cast.critDouble') : mentionsSave ? t('cast.saveHint', { dc: spellSaveDc(sheet) ?? '–' }) : ''].filter(Boolean).join(' · ')}
              </span>
            </span>
          </label>
        )}
        {damage && preview && doDamage && <OwnField label={t(healing ? 'rolls.ownHealing' : 'rolls.ownDamage')} value={ownDamage} onChange={setOwnDamage} min={0} />}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={!canCast || busy || !ownValid} onClick={() => void cast()}>
            {busy ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
            {attackKind && rollAttack ? t('cast.castAndRoll') : t('cast.cast')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Aktuelle Konzentration mit „Beenden“ (Zauber-Reiter und Hauptseite) */
export function ConcentrationBanner() {
  const { t } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const c = sheet.spellcasting.concentration;
  if (!c?.name) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-600/50 bg-sky-50 px-3 py-2 text-sky-950 dark:border-sky-400/40 dark:bg-sky-950/60dark:text-sky-100">
      <Brain className="h-4 w-4 shrink-0" />
      <span className="font-semibold">{t('cast.concentratingOn', { name: c.name })}</span>
      <span className="flex-1 text-xs opacity-80">{t('cast.concentrationRule')}</span>
      {!readOnly && (
        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs print:hidden" onClick={() => set(['spellcasting', 'concentration'], null)}>
          <X className="h-3.5 w-3.5" />
          {t('cast.end')}
        </button>
      )}
    </div>
  );
}

/**
 * Sinken die Lebenspunkte (inkl. temporärer) während der Konzentration, nennt die App den Rettungswurf; bei 0 LP
 * endet die Konzentration. Wartet kurz, bis die Eingabe abgeschlossen ist (z. B. „12“ statt „1“).
 */
export function ConcentrationWatch() {
  const { t } = useTranslation();
  const toast = useToast();
  const { sheet, set, readOnly } = useSheet();
  const hp = sheet.combat.hpCurrent + (sheet.combat.hpTemp || 0);
  const conc = sheet.spellcasting.concentration?.name || null;
  const base = useRef({ hp, conc });
  useEffect(() => {
    if (conc !== base.current.conc) {
      base.current = { hp, conc };
      return;
    }
    const timer = window.setTimeout(() => {
      const lost = base.current.hp - hp;
      base.current = { hp, conc };
      if (readOnly || !conc || lost <= 0) return;
      if (sheet.combat.hpCurrent <= 0) {
        set(['spellcasting', 'concentration'], null);
        toast.show(t('cast.lostAtZero', { name: conc }));
      } else toast.show(t('cast.checkNeeded', { name: conc, dc: concentrationDc(lost), damage: lost }));
    }, 1200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hp, conc]);
  return null;
}

/** Würfelergebnisse als Karten (Summe groß, Einzelwürfel klein) */
export function RollResultCards({ results }: { results: RollOut[] }) {
  const { t } = useTranslation();
  return (
    <>
      {results.map((r) => (
        <div key={r.label} className="rounded-lg border border-parchment-400/60 p-3 dark:border-night-700">
          <p className="text-sm font-semibold">{r.label}</p>
          <p className="flex items-baseline gap-3">
            <span className="font-display text-4xl font-bold tabular-nums">{r.total}</span>
            <span className="text-sm text-parchment-700 dark:text-parchment-400">
              {r.dice.length === 0 ? (
                `${r.expression} (${t('rolls.manual')})`
              ) : (
                <>
                  {r.expression}: {r.dice.map((d) => (d.dropped !== undefined ? `${d.value} (${t('cast.dropped', { value: d.dropped })})` : d.value)).join(', ')}
                  {r.modifier ? ` ${r.modifier > 0 ? '+' : '−'} ${Math.abs(r.modifier)}` : ''}
                </>
              )}
            </span>
          </p>
        </div>
      ))}
    </>
  );
}
