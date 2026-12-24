import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Calculator, Plus, Wand2 } from 'lucide-react';
import {
  CHALLENGE_RATINGS,
  DAMAGE_TYPES,
  TRAIT_PRESETS,
  attackText,
  averageDice,
  challengeInfo,
  damageDiceSchema,
  diceForDamage,
  hitDiceFor,
  monsterOffense,
  monsterTargets,
  normalizeCr,
  rateMonster,
  type DamageType,
  type MonsterStats,
} from '@zauberbuch/shared';

interface Props {
  stats: MonsterStats;
  ac: number | null;
  hp: number | null;
  /** kurze Angabe für die Kampfhilfe, falls noch keine Aktionen eingetragen sind */
  attack: string;
  damageDice: string | null;
  onChange: (v: { stats?: MonsterStats; ac?: number; hp?: number }) => void;
}

/** Rechenhilfe im Monster-Formular: Richtwerte zum gewünschten HG, errechneter HG, Trefferwürfel, Angriffe und Merkmale */
export function MonsterBuilder({ stats, ac, hp, attack, damageDice, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const en = i18n.language.startsWith('en');
  const locale = en ? 'en' : 'de';
  const die = en ? 'd' : 'W';
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState<string | null>(null);
  // von Hand überschriebene Angaben (leer = aus den Aktionen gelesen)
  const [manual, setManual] = useState({ dpr: '', attack: '', dc: '' });
  const read = useMemo(() => monsterOffense(stats, { attack, damageDice }), [stats, attack, damageDice]);
  const num = (v: string, auto: number | null) => (v === '' ? auto : Number(v));
  const offense = { dpr: num(manual.dpr, read.dpr) ?? 0, attack: num(manual.attack, read.attack), dc: num(manual.dc, read.dc) };
  const rating = rateMonster({ ac, hp, stats, offense });
  const cr = goal ?? normalizeCr(stats.cr) ?? '1';
  const target = monsterTargets(cr)!;

  const applyTargets = () => {
    const dice = hitDiceFor(target.hp, stats.size, stats.abilities.con, die);
    onChange({ ac: target.ac, hp: dice.average, stats: { ...stats, cr, hitDice: dice.text } });
  };
  const hdAverage = stats.hitDice ? averageDice(stats.hitDice) : null;

  const [atk, setAtk] = useState({ name: '', kind: 'melee' as 'melee' | 'ranged', bonus: '', reach: '5', dice: '', type: 'slashing' as DamageType });
  const pb = challengeInfo(cr)?.proficiency ?? 2;
  const mod = Math.max(0, ...[stats.abilities.str, stats.abilities.dex].map((v) => Math.floor(((v ?? 10) - 10) / 2)));
  const defaults = { bonus: stats.abilities.str || stats.abilities.dex ? mod + pb : target.attack, dice: diceForDamage(target.dpr, mod) };
  const parsedDice = damageDiceSchema.safeParse(atk.dice || defaults.dice);
  const addAttack = () => {
    if (!atk.name.trim() || !parsedDice.success || !parsedDice.data) return;
    const text = attackText(
      { name: atk.name, kind: atk.kind, bonus: atk.bonus === '' ? defaults.bonus : Number(atk.bonus) || 0, reach: Number(atk.reach) || 5, longRange: atk.kind === 'ranged' ? (Number(atk.reach) || 5) * 4 : null, dice: parsedDice.data, type: atk.type },
      locale,
      t(`damageType.${atk.type}`),
    );
    onChange({ stats: { ...stats, actions: [...stats.actions, { name: atk.name.trim(), text }] } });
    setAtk({ ...atk, name: '', bonus: '', dice: '' });
  };

  const row = (label: string, want: number, have: number | null) => (
    <tr key={label} className="border-t border-parchment-300/70 dark:border-night-700">
      <th scope="row" className="py-1 text-left font-normal">
        {label}
      </th>
      <td className="py-1 text-right tabular-nums">{want}</td>
      <td className="py-1 text-right font-semibold tabular-nums">{have ?? '–'}</td>
    </tr>
  );
  const field = (k: 'dpr' | 'attack' | 'dc') => (
    <label className="text-sm">
      {t(`builder.${k}`)}
      <input
        className="input mt-0.5 !py-1 text-center"
        inputMode="numeric"
        value={manual[k]}
        placeholder={read[k] === null ? '–' : String(read[k])}
        onChange={(e) => setManual({ ...manual, [k]: e.target.value.replace(/\D/g, '').slice(0, 3) })}
      />
    </label>
  );

  return (
    <section className="rounded-lg border border-amber-600/50 bg-amber-50/60 p-3 dark:border-amber-700/50 dark:bg-amber-950/20" data-testid="monster-builder">
      <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Calculator className="h-5 w-5" />
        <span className="flex-1 font-display font-bold">{t('builder.title')}</span>
        {rating && (
          <span className="text-sm" data-testid="builder-cr">
            {t('builder.result', { cr: rating.cr })}
          </span>
        )}
        <span className="text-sm underline">{open ? t('builder.close') : t('builder.open')}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-4">
          <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('builder.hint')}</p>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-sm">
                  {t('builder.goal')}
                  <select className="input mt-0.5 !py-1" value={cr} onChange={(e) => setGoal(e.target.value)}>
                    {CHALLENGE_RATINGS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="btn-secondary !py-1" onClick={applyTargets} title={t('builder.applyHint')}>
                  <Wand2 className="h-4 w-4" />
                  {t('builder.apply')}
                </button>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-parchment-700 dark:text-parchment-400">
                    <th />
                    <th className="text-right font-normal">{t('builder.target')}</th>
                    <th className="text-right font-normal">{t('builder.current')}</th>
                  </tr>
                </thead>
                <tbody>
                  {row(t('combat.ac'), target.ac, ac)}
                  {row(t('combat.hp'), target.hp, hp)}
                  {row(t('builder.dpr'), target.dpr, offense.dpr)}
                  {row(t('builder.attack'), target.attack, offense.attack)}
                  {row(t('builder.dc'), target.dc, offense.dc)}
                </tbody>
              </table>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t('builder.calculated')}</p>
              {rating ? (
                <>
                  <p className="text-lg">
                    <strong>{t('builder.result', { cr: rating.cr })}</strong>
                    <span className="block text-sm text-parchment-700 dark:text-parchment-400">{t('builder.parts', { def: rating.defensive, off: rating.offensive })}</span>
                  </p>
                  {rating.notes.length > 0 && <p className="text-xs">{t('builder.considered', { list: rating.notes.map((n) => t(`builder.note.${n}`)).join(', ') })}</p>}
                  {offense.dpr === 0 && <p className="text-xs text-amber-800 dark:text-amber-300">{t('builder.noDamage')}</p>}
                  {normalizeCr(stats.cr) !== rating.cr && (
                    <button type="button" className="btn-secondary !py-1" onClick={() => onChange({ stats: { ...stats, cr: rating.cr } })}>
                      {t('builder.useCr', { cr: rating.cr })}
                    </button>
                  )}
                </>
              ) : (
                <p className="text-sm italic">{t('builder.needHp')}</p>
              )}
              <div className="grid grid-cols-3 gap-2">
                {field('dpr')}
                {field('attack')}
                {field('dc')}
              </div>
              <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('builder.readHint')}</p>
              <div className="flex flex-wrap gap-2">
                {hdAverage !== null && hdAverage !== hp && (
                  <button type="button" className="btn-ghost !px-2 !py-1 text-sm" onClick={() => onChange({ hp: hdAverage })}>
                    {t('builder.hpFromDice', { hp: hdAverage, dice: stats.hitDice })}
                  </button>
                )}
                {!!hp && (hdAverage === null || hdAverage !== hp) && (
                  <button type="button" className="btn-ghost !px-2 !py-1 text-sm" onClick={() => onChange({ stats: { ...stats, hitDice: hitDiceFor(hp, stats.size, stats.abilities.con, die).text } })}>
                    {t('builder.diceFromHp', { dice: hitDiceFor(hp, stats.size, stats.abilities.con, die).text })}
                  </button>
                )}
              </div>
            </div>
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">{t('builder.addAttack')}</legend>
            <div className="flex flex-wrap items-end gap-2 text-sm">
              <label className="min-w-[9rem] flex-1">
                {t('builder.attackName')}
                <input className="input mt-0.5 !py-1" value={atk.name} maxLength={100} onChange={(e) => setAtk({ ...atk, name: e.target.value })} placeholder={t('builder.attackNamePlaceholder')} />
              </label>
              <label>
                {t('builder.kind')}
                <select className="input mt-0.5 !py-1" value={atk.kind} onChange={(e) => setAtk({ ...atk, kind: e.target.value as 'melee' | 'ranged', reach: e.target.value === 'melee' ? '5' : '80' })}>
                  <option value="melee">{t('builder.melee')}</option>
                  <option value="ranged">{t('builder.ranged')}</option>
                </select>
              </label>
              <label>
                {t('builder.reach')}
                <select className="input mt-0.5 !py-1" value={atk.reach} onChange={(e) => setAtk({ ...atk, reach: e.target.value })}>
                  {(atk.kind === 'melee' ? [5, 10, 15, 20] : [20, 30, 60, 80, 100, 120, 150]).map((ft) => (
                    <option key={ft} value={ft}>
                      {en ? `${ft} ft.` : `${String(Math.round(ft * 3) / 10).replace('.', ',')} m`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="w-20">
                {t('builder.bonus')}
                <input className="input mt-0.5 !py-1 text-center" value={atk.bonus} maxLength={3} onChange={(e) => setAtk({ ...atk, bonus: e.target.value.replace(/[^\d-]/g, '') })} placeholder={`+${defaults.bonus}`} />
              </label>
              <label className="w-28">
                {t('builder.damage')}
                <input className={`input mt-0.5 !py-1 text-center ${parsedDice.success ? '' : 'input-error'}`} value={atk.dice} maxLength={30} onChange={(e) => setAtk({ ...atk, dice: e.target.value })} placeholder={en ? defaults.dice : defaults.dice.replace('d', 'W')} />
              </label>
              <label>
                {t('builder.damageType')}
                <select className="input mt-0.5 !py-1" value={atk.type} onChange={(e) => setAtk({ ...atk, type: e.target.value as DamageType })}>
                  {DAMAGE_TYPES.filter((d) => d !== 'healing').map((d) => (
                    <option key={d} value={d}>
                      {t(`damageType.${d}`)}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn-secondary !py-1" disabled={!atk.name.trim() || !parsedDice.success} onClick={addAttack}>
                <Plus className="h-4 w-4" />
                {t('builder.addToActions')}
              </button>
            </div>
          </fieldset>
          <div>
            <p className="mb-1 text-sm font-semibold">{t('builder.traits')}</p>
            <div className="flex flex-wrap gap-1.5">
              {TRAIT_PRESETS.map((p) => {
                const f = p[locale];
                const has = stats.traits.some((x) => x.name === p.de.name || x.name === p.en.name);
                return (
                  <button
                    key={p.key}
                    type="button"
                    disabled={has}
                    title={f.text}
                    onClick={() => onChange({ stats: { ...stats, traits: [...stats.traits, { ...f }] } })}
                    className="rounded-full border border-parchment-500/60 px-2.5 py-0.5 text-sm hover:bg-parchment-200 disabled:opacity-50 dark:border-night-700 dark:hover:bg-night-700"
                  >
                    {has ? '✓' : '+'} {f.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
