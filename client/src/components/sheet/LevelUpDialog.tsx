import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowBigUpDash, Dices } from 'lucide-react';
import { ABILITIES, clampSpellChoice, emptySpellChoice, hasSpellChoice, spellChoiceRules, MULTICLASS_PREREQS, MULTICLASS_PROFICIENCIES, classKey, formatClassLevels, meetsPrereq, multiclassSlots, parseClassLevels, sourceAllowed, abilityModifier, formatModifier, proficiencyBonusForLevel, type Ability, type MulticlassKey, type WikiEntryDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Modal } from '../Modal';
import { Alert, PageSpinner } from '../ui';
import { Markdown } from '../Markdown';
import { SpellPicker } from '../SpellPicker';
import { spellClassOf, useSpellClass } from '../wiki/ClassSpells';
import type { ClassEntry } from '../../lib/characterWizard';
import { applyLevelUp, averageHp, conBonusFor, detectClass, hitDie, isAsi, nextHitDice, resolveCaster, xpForLevel } from '../../lib/levelUp';
import { useSheet } from './SheetContext';

type HpMode = 'average' | 'roll' | 'manual';
type AsiMode = 'two' | 'one' | 'feat';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="border-b border-parchment-400/70 pb-1 font-display text-lg font-bold dark:border-night-700">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Stufenaufstieg: neue Stufe mit Trefferpunkten (Durchschnitt, Würfeln oder eigener Wert), neuen Klassen- und
 * Unterklassenmerkmalen aus dem Wiki, Wahl der Unterklasse, Attributswerterhöhung bzw. Talent, Zauberplätzen.
 */
export function LevelUpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { sheet, set, sources, milestone, storyId } = useSheet();
  const [wiki, setWiki] = useState<WikiEntryDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [hpMode, setHpMode] = useState<HpMode>('average');
  const [rolled, setRolled] = useState<number | null>(null);
  const [manualHp, setManualHp] = useState('');
  const [subclass, setSubclass] = useState('');
  const [asiMode, setAsiMode] = useState<AsiMode>('two');
  const [asiA, setAsiA] = useState<Ability | ''>('');
  const [asiB, setAsiB] = useState<Ability | ''>('');
  const [feat, setFeat] = useState('');
  /** Welche Klasse steigt auf: Index in „Klasse & Stufe“ oder „new“ (Multiclassing) */
  const [target, setTarget] = useState<number | 'new'>(0);
  const [newClassId, setNewClassId] = useState('');
  const [ignorePrereq, setIgnorePrereq] = useState(false);
  const [spellPicks, setSpellPicks] = useState(emptySpellChoice);

  useEffect(() => {
    if (!open) return;
    setHpMode('average');
    setRolled(null);
    setManualHp('');
    setSubclass('');
    setAsiMode('two');
    setAsiA('');
    setAsiB('');
    setFeat('');
    setTarget(0);
    setNewClassId('');
    setIgnorePrereq(false);
    setSpellPicks(emptySpellChoice());
    if (!wiki) api.wiki().then((r) => setWiki(r.entries), setError);
  }, [open, wiki]);
  // andere Klasse, andere Zauberliste
  useEffect(() => setSpellPicks(emptySpellChoice()), [target, newClassId]);

  const classes = useMemo(() => (wiki ?? []).filter((e): e is ClassEntry => e.kind === 'class'), [wiki]);
  // Talente und Unterklassen nur aus den Quellen der Geschichte des Bogens
  const feats = (wiki ?? []).filter((e) => e.kind === 'feat' && sourceAllowed(sources, e.sourceId)).map((e) => e.name);
  const level = sheet.identity.level;
  const n = Math.min(20, level + 1);

  // Klassen des Bogens („Kleriker (Leben) 3 / Magier 2“) mit erkannter Wiki-Klasse und Unterklasse
  const parts = useMemo(
    () => parseClassLevels(sheet.identity.classLevel, level).map((p) => ({ ...p, ...detectClass(p.label, classes) })),
    [sheet.identity.classLevel, level, classes],
  );
  const single = parts.length <= 1;
  const spellClassFromSheet = useSpellClass(sheet.spellcasting.className);
  const autoSpellClass = (c: ClassEntry | null, label: string) => spellClassOf(t, c?.name ?? '') ?? spellClassOf(t, c?.nameEn ?? '') ?? spellClassOf(t, label);
  const taken = new Set(parts.map((p) => p.cls?.id).filter(Boolean));
  const newOptions = classes.filter((c) => !taken.has(c.id) && sourceAllowed(sources, c.sourceId));
  const newCls = target === 'new' ? (classes.find((c) => c.id === newClassId) ?? null) : null;
  const part = target === 'new' ? null : (parts[target] ?? null);
  const cls = target === 'new' ? newCls : (part?.cls ?? null);
  const currentSub = part?.subclass ?? null;
  const classLevelBefore = target === 'new' ? 0 : (part?.level ?? level);
  const k = classLevelBefore + 1;
  const multiclassing = target === 'new' && parts.length > 0;

  // Trefferwürfel: der aufsteigenden Klasse (neue Klasse ohne Angabe: W8)
  const die = target === 'new' ? Number.parseInt((newCls?.data.hitDie ?? '').replace(/\D/g, ''), 10) || 8 : hitDie(sheet, cls);
  const con = abilityModifier(sheet.abilities.con);
  const avg = averageHp(die) + con;

  // Voraussetzungen fürs Multiclassing (SRD): neue Klasse und alle bisherigen Klassen
  const prereqProblems = multiclassing
    ? [newCls ? { name: newCls.name, key: classKey(newCls.name, newCls.nameEn) } : null, ...parts.map((p) => ({ name: p.cls?.name ?? p.label, key: classKey(p.cls?.name, p.cls?.nameEn, p.label.replace(/\s*\(.*\)\s*/, '')) }))]
        .filter((x): x is { name: string; key: MulticlassKey } => !!x?.key)
        .filter((x) => !meetsPrereq(x.key, sheet.abilities))
    : [];
  const newKey = newCls ? classKey(newCls.name, newCls.nameEn) : null;
  const newProfs = multiclassing && newKey ? MULTICLASS_PROFICIENCIES[newKey] : null;

  // Unterklasse: wird auf dieser Klassenstufe gewählt, wenn noch keine im Bogen steht
  const subLevel = cls ? Math.min(...cls.data.subclasses.flatMap((s) => s.features.map((f) => f.level)), 99) : 99;
  const subclassOptions = cls ? cls.data.subclasses.filter((x) => sourceAllowed(sources, x.sourceId ?? cls.sourceId)) : [];
  const choosesSubclass = !!cls && !currentSub && subclassOptions.length > 0 && subLevel <= k;
  const sub = currentSub ?? cls?.data.subclasses.find((s) => s.name === subclass) ?? null;
  const classFeatures = cls?.data.features.filter((f) => f.level === k) ?? [];
  const asi = classFeatures.some(isAsi);
  const subFeatures = sub ? sub.features.filter((f) => (currentSub ? f.level === k : f.level <= k)) : [];
  const features = [...classFeatures.filter((f) => !isAsi(f)).map((f) => ({ ...f, from: cls!.name })), ...subFeatures.map((f) => ({ ...f, from: sub!.name }))];

  const increase: Partial<Record<Ability, number>> = {};
  if (asi && asiMode === 'one' && asiA) increase[asiA] = 2;
  if (asi && asiMode === 'two') {
    if (asiA) increase[asiA] = 1;
    if (asiB) increase[asiB] = (increase[asiB] ?? 0) + 1;
  }
  const hpGain = hpMode === 'average' ? avg : hpMode === 'roll' ? (rolled ?? 0) + con : Number.parseInt(manualHp, 10) || 0;
  const conBonus = conBonusFor(sheet, increase, n);

  // Neue „Klasse & Stufe“
  const label = (base: string) => (choosesSubclass && subclass && !base.includes(subclass) ? `${base} (${subclass})` : base);
  const partsAfter: { label: string; level: number; cls: ClassEntry | null }[] = parts.map((p, idx) => (idx === target ? { label: label(p.label), level: p.level + 1, cls: p.cls } : { label: p.label, level: p.level, cls: p.cls }));
  if (target === 'new' && newCls) partsAfter.push({ label: label(newCls.name), level: 1, cls: newCls });
  const classLevelText = partsAfter.length ? formatClassLevels(partsAfter) : '';

  // Zauberwirken: eine Klasse wie bisher (auch nach „Klasse (Zauberwirken)“), mehrere Klassen nach den Multiclassing-Regeln
  const casterOf = (p: { cls: ClassEntry | null; label: string }) => resolveCaster(p.cls, autoSpellClass(p.cls, p.label) ?? (single && target !== 'new' ? spellClassFromSheet : null));
  const casterInfo = casterOf(target === 'new' ? { cls: newCls, label: newCls?.name ?? '' } : { cls, label: part?.label ?? '' });
  const slotsBefore = sheet.spellcasting.slots.map((s) => s.total);
  const table = partsAfter.length > 1 ? multiclassSlots(partsAfter.map((p) => { const c = casterOf(p); return { type: c.type, level: p.level, table: p.cls?.data.slotTable }; })) : casterInfo.slots(k);
  const pactOnly = partsAfter.length <= 1 && casterInfo.type === 'pact';
  // Tabelle nach SRD; zusätzliche, selbst eingetragene Plätze bleiben erhalten (nur reine Paktmagie ersetzt, da sich ihr Grad verschiebt)
  const slotsAfter = table ? (pactOnly ? table : table.map((v, i) => Math.max(v, slotsBefore[i] ?? 0))) : null;
  const slotChanges = slotsAfter ? slotsAfter.map((v, i) => ({ grade: i + 1, from: slotsBefore[i], to: v })).filter((x) => x.from !== x.to) : [];
  // Zauberwirken im Bogen ergänzen, wenn es noch fehlt (z. B. Paladin/Waldläufer, die erst ab Stufe 2 zaubern)
  const caster = casterInfo.ability && slotsAfter?.some((v) => v > 0) ? { className: sheet.spellcasting.className || cls?.name || '', ability: casterInfo.ability } : null;
  const casterAbilityNew = caster && sheet.spellcasting.ability === 'none' ? caster.ability : null;
  // Zauber der aufsteigenden Klasse wählen: Anzahl nach ihrer neuen Klassenstufe und dem Attribut nach der Erhöhung
  const severalCasters = partsAfter.filter((p) => casterOf(p).type).length > 1;
  const castAbility = (!severalCasters && sheet.spellcasting.ability !== 'none' ? sheet.spellcasting.ability : null) ?? casterInfo.ability;
  const spellRules = casterInfo.type
    ? spellChoiceRules({
        classKey: casterInfo.srdKey,
        classLevel: k,
        mod: castAbility ? abilityModifier(Math.min(20, sheet.abilities[castAbility] + (increase[castAbility] ?? 0))) : 0,
        modBefore: castAbility ? abilityModifier(sheet.abilities[castAbility]) : 0,
        slots: casterInfo.slots(k),
        cantrips: casterInfo.cantrips(k),
        cantripsBefore: classLevelBefore > 0 ? casterInfo.cantrips(classLevelBefore) : 0,
        sheetSpells: sheet.spellcasting.spells,
        severalCasters,
      })
    : null;
  const spellChoice = spellRules && hasSpellChoice(spellRules) ? { rules: spellRules, choice: clampSpellChoice(spellRules, spellPicks) } : null;
  const xpNeeded = xpForLevel(n);
  // Klassentabelle der aufsteigenden Klasse: bekannte Zaubertricks und eigene Spalten (nur Hinweis)
  const tableChanges: [string, string, string][] = [];
  const cBefore = classLevelBefore > 0 ? casterInfo.cantrips(classLevelBefore) : 0;
  const cAfter = casterInfo.cantrips(k);
  if (cAfter !== null && cAfter !== cBefore) tableChanges.push([t('levelUp.cantripsKnown'), String(cBefore ?? 0), String(cAfter)]);
  for (const col of casterInfo.extras) {
    const before = (classLevelBefore > 0 && col.values[classLevelBefore - 1]) || '–';
    const after = col.values[k - 1] || '–';
    if (before !== after) tableChanges.push([col.name, before, after]);
  }

  const ok =
    level < 20 &&
    (target !== 'new' || (!!newCls && (prereqProblems.length === 0 || ignorePrereq))) &&
    (hpMode !== 'roll' || rolled !== null) &&
    (hpMode !== 'manual' || (Number.parseInt(manualHp, 10) || 0) > 0) &&
    (!choosesSubclass || !!subclass) &&
    (!asi || (asiMode === 'one' ? !!asiA : asiMode === 'two' ? !!asiA && !!asiB && asiA !== asiB : !!feat.trim()));

  const apply = () => {
    const next = applyLevelUp(sheet, {
      newLevel: n,
      hpGain,
      conBonus,
      features,
      className: partsAfter.length > 1 ? (cls?.name ?? part?.label ?? '') : '',
      classLevel: k,
      classLevelText,
      abilityIncrease: increase,
      feat: asi && asiMode === 'feat' ? feat.trim() : null,
      slots: slotsAfter && slotChanges.length ? slotsAfter : null,
      caster,
      spells: spellChoice,
      die,
      proficiencies: newProfs ? { armor: newProfs.armor, weapons: newProfs.weapons, notes: newProfs.extras.map((x) => t(`levelUp.mcExtra.${x}`)) } : null,
    });
    for (const key of ['identity', 'abilities', 'combat', 'features', 'spellcasting', 'proficiencies'] as const) set([key], next[key]);
    onClose();
  };

  const abilityOptions = (exclude?: Ability | '') =>
    ABILITIES.filter((a) => a !== exclude).map((a) => (
      <option key={a} value={a} disabled={sheet.abilities[a] >= 20}>
        {t(`sheet.ability.${a}`)} ({sheet.abilities[a]})
      </option>
    ));

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="max-w-3xl"
      title={
        <span className="flex items-center gap-2">
          <ArrowBigUpDash className="h-5 w-5" />
          {t('levelUp.title', { name: sheet.identity.name || t('levelUp.character') })}
        </span>
      }
    >
      {error ? (
        <Alert>{errorMessage(t, error)}</Alert>
      ) : !wiki ? (
        <PageSpinner />
      ) : level >= 20 ? (
        <p>{t('levelUp.max')}</p>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-display text-xl font-bold">{cls ? (classLevelBefore === 0 ? t('levelUp.newClassShort', { name: cls.name }) : `${cls.name} ${classLevelBefore}`) : t('levelUp.level', { n: level })}</span>
            <span className="text-xl">→</span>
            <span className="font-display text-xl font-bold text-emerald-800 dark:text-emerald-300">{cls ? `${cls.name} ${k}` : t('levelUp.level', { n })}</span>
            {(partsAfter.length > 1 || target === 'new') && <span className="text-sm text-parchment-700 dark:text-parchment-400">{t('levelUp.totalLevel', { from: level, to: n })}</span>}
            <span className="ml-auto text-sm text-parchment-700 dark:text-parchment-400">
              {(milestone.active || sheet.identity.xp < xpNeeded) && (milestone.level ?? 0) >= n
                ? t('levelUp.milestoneOk', { level: n })
                : milestone.active
                  ? t('levelUp.milestoneMissing')
                  : sheet.identity.xp >= xpNeeded
                  ? t('levelUp.xpOk', { xp: sheet.identity.xp.toLocaleString('de'), need: xpNeeded.toLocaleString('de') })
                  : t('levelUp.xpMissing', { xp: sheet.identity.xp.toLocaleString('de'), need: xpNeeded.toLocaleString('de') })}
            </span>
          </div>
          <Section title={t('levelUp.whichClass')}>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('levelUp.whichClass')}>
              {parts.map((p, idx) => (
                <label key={idx} className="chip-check">
                  <input type="radio" name="lu-class" checked={target === idx} onChange={() => (setTarget(idx), setSubclass(''))} />
                  {p.label} {p.level} → {p.level + 1}
                </label>
              ))}
              {parts.length === 0 && (
                <label className="chip-check">
                  <input type="radio" name="lu-class" checked={target === 0} onChange={() => setTarget(0)} />
                  {t('levelUp.level', { n })}
                </label>
              )}
              <label className="chip-check">
                <input type="radio" name="lu-class" checked={target === 'new'} onChange={() => (setTarget('new'), setSubclass(''))} />
                {parts.length ? t('levelUp.addClass') : t('levelUp.chooseClass')}
              </label>
            </div>
            {target === 'new' && (
              <div className="space-y-2">
                <select className="input max-w-sm" value={newClassId} onChange={(e) => (setNewClassId(e.target.value), setSubclass(''))} aria-label={t('levelUp.newClass')}>
                  <option value="">{t('levelUp.newClassPlaceholder')}</option>
                  {newOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {multiclassing && newCls && (
                  <>
                    {prereqProblems.length > 0 ? (
                      <div className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
                        <p className="font-semibold">{t('levelUp.prereqMissing')}</p>
                        <ul className="list-disc pl-5">
                          {prereqProblems.map((x) => (
                            <li key={x.name}>
                              {x.name}: {MULTICLASS_PREREQS[x.key].map((alt) => alt.map((a) => `${t(`sheet.ability.${a}`)} 13`).join(` ${t('levelUp.and')} `)).join(` ${t('levelUp.or')} `)}
                            </li>
                          ))}
                        </ul>
                        <label className="mt-1 flex items-center gap-2">
                          <input type="checkbox" checked={ignorePrereq} onChange={(e) => setIgnorePrereq(e.target.checked)} />
                          {t('levelUp.ignorePrereq')}
                        </label>
                      </div>
                    ) : (
                      <p className="text-sm text-emerald-800 dark:text-emerald-300">{newKey ? t('levelUp.prereqOk') : t('levelUp.prereqUnknown')}</p>
                    )}
                    {newProfs && (newProfs.armor.length > 0 || newProfs.weapons.length > 0 || newProfs.extras.length > 0) && (
                      <p className="text-sm">
                        <strong>{t('levelUp.mcProficiencies')}:</strong>{' '}
                        {[...newProfs.armor.map((a) => t(`levelUp.mcArmor.${a}`)), ...newProfs.weapons.map((w) => t(`levelUp.mcWeapons.${w}`)), ...newProfs.extras.map((x) => t(`levelUp.mcExtra.${x}`))].join(', ')}
                      </p>
                    )}
                    {multiclassing && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('levelUp.mcHint')}</p>}
                  </>
                )}
              </div>
            )}
          </Section>
          {!cls && target !== 'new' && <Alert kind="info">{t('levelUp.noClass')}</Alert>}

          <Section title={t('levelUp.hp')}>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('levelUp.hp')}>
              <label className="chip-check">
                <input type="radio" name="lu-hp" checked={hpMode === 'average'} onChange={() => setHpMode('average')} />
                {t('levelUp.average', { avg: averageHp(die), con: formatModifier(con), total: avg })}
              </label>
              <label className="chip-check">
                <input type="radio" name="lu-hp" checked={hpMode === 'roll'} onChange={() => setHpMode('roll')} />
                {t('levelUp.roll', { die, con: formatModifier(con) })}
                {rolled !== null && hpMode === 'roll' && <strong>= {rolled + con}</strong>}
              </label>
              <label className="chip-check">
                <input type="radio" name="lu-hp" checked={hpMode === 'manual'} onChange={() => setHpMode('manual')} />
                {t('levelUp.manual')}
              </label>
            </div>
            {hpMode === 'roll' && (
              <button type="button" className="btn-secondary !py-1" onClick={() => setRolled(1 + Math.floor(Math.random() * die))}>
                <Dices className="h-4 w-4" />
                {rolled === null ? t('levelUp.rollButton', { die }) : t('levelUp.rollAgain', { value: rolled })}
              </button>
            )}
            {hpMode === 'manual' && (
              <input
                className="input !w-28"
                inputMode="numeric"
                value={manualHp}
                onChange={(e) => setManualHp(e.target.value.replace(/\D/g, '').slice(0, 3))}
                aria-label={t('levelUp.manual')}
                placeholder="+TP"
              />
            )}
            <p>
              {t('levelUp.hpResult', { from: sheet.combat.hpMax, to: sheet.combat.hpMax + Math.max(1, hpGain) + conBonus, dice: nextHitDice(sheet, die, n).total })}
              {conBonus > 0 && <span className="text-sm text-parchment-700 dark:text-parchment-400"> {t('levelUp.conBonus', { n: conBonus })}</span>}
            </p>
          </Section>

          {choosesSubclass && cls && (
            <Section title={t('levelUp.chooseSubclass', { title: cls.data.subclassTitle || t('wiki.class.subclasses') })}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {subclassOptions.map((s) => (
                  <label key={s.name} className="chip-check chip-check-block">
                    <input type="radio" name="lu-sub" checked={subclass === s.name} onChange={() => setSubclass(s.name)} />
                    <span>
                      <strong>{s.name}</strong>
                      {s.description && <span className="block text-sm opacity-80">{s.description.replace(/[*_#]/g, '').slice(0, 140)}</span>}
                    </span>
                  </label>
                ))}
              </div>
            </Section>
          )}

          {asi && (
            <Section title={t('levelUp.asi')}>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('levelUp.asi')}>
                {(['two', 'one', 'feat'] as AsiMode[]).map((m) => (
                  <label key={m} className="chip-check">
                    <input type="radio" name="lu-asi" checked={asiMode === m} onChange={() => setAsiMode(m)} />
                    {t(`levelUp.asiModes.${m}`)}
                  </label>
                ))}
              </div>
              {asiMode === 'feat' ? (
                <div className="max-w-md">
                  <input
                    className="input"
                    list="lu-feats"
                    value={feat}
                    maxLength={100}
                    onChange={(e) => setFeat(e.target.value)}
                    placeholder={t('levelUp.featPlaceholder')}
                    aria-label={t('levelUp.asiModes.feat')}
                  />
                  <datalist id="lu-feats">
                    {feats.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </div>
              ) : (
                <div className="grid max-w-lg grid-cols-1 gap-2 sm:grid-cols-2">
                  <select className="input" value={asiA} onChange={(e) => setAsiA(e.target.value as Ability)} aria-label={asiMode === 'one' ? '+2' : '+1 (1)'}>
                    <option value="">{asiMode === 'one' ? '+2 …' : '+1 …'}</option>
                    {abilityOptions(asiMode === 'two' ? asiB : '')}
                  </select>
                  {asiMode === 'two' && (
                    <select className="input" value={asiB} onChange={(e) => setAsiB(e.target.value as Ability)} aria-label="+1 (2)">
                      <option value="">+1 …</option>
                      {abilityOptions(asiA)}
                    </select>
                  )}
                </div>
              )}
            </Section>
          )}

          <Section title={t('levelUp.features')}>
            {features.length === 0 ? (
              <p className="text-sm italic text-parchment-700 dark:text-parchment-400">
                {cls ? (choosesSubclass && !subclass ? t('levelUp.chooseFirst') : t('levelUp.noFeatures')) : t('levelUp.noClassFeatures')}
              </p>
            ) : (
              <div className="space-y-2">
                {features.map((f, i) => (
                  <div key={i} className="rounded-lg border border-parchment-400/70 bg-parchment-200/30 px-3 py-2 dark:border-night-700 dark:bg-night-900/40">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <strong className="font-display">{f.name}</strong>
                      <span className="ml-auto text-xs text-parchment-700 dark:text-parchment-400">{t('levelUp.featureFrom', { from: f.from, level: f.level })}</span>
                    </div>
                    <Markdown links className="!text-sm">
                      {f.text}
                    </Markdown>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {spellChoice && (
            <Section title={t('spellChoice.title')}>
              <SpellPicker
                key={`${target}-${newClassId}`}
                rules={spellChoice.rules}
                choice={spellChoice.choice}
                onChange={setSpellPicks}
                lists={casterInfo.lists}
                wikiClassId={cls?.id}
                storyId={storyId}
                sheetSpells={sheet.spellcasting.spells}
                otherClasses={spellChoice.rules.kind === 'free' || (casterInfo.srdKey === 'bard' && k >= 10)}
              />
            </Section>
          )}

          <Section title={t('levelUp.other')}>
            <table className="w-full text-sm">
              <tbody>
                {[
                  ...slotChanges.map((s) => [t('levelUp.slots', { grade: s.grade }), String(s.from), String(s.to)]),
                  ...(casterAbilityNew ? [[t('sheet.spellAbility'), '–', t(`sheet.ability.${casterAbilityNew}`)]] : []),
                  ...tableChanges,
                  [t('sheet.proficiencyBonus'), `+${proficiencyBonusForLevel(level)}`, `+${proficiencyBonusForLevel(n)}`],
                  ...Object.entries(increase).map(([a, v]) => [t(`sheet.ability.${a}`), String(sheet.abilities[a as Ability]), String(Math.min(20, sheet.abilities[a as Ability] + (v ?? 0)))]),
                  ...(milestone.active ? [] : [[t('levelUp.nextLevel'), n < 20 ? `${xpForLevel(n).toLocaleString('de')} EP` : '–', n < 20 ? `${xpForLevel(n + 1).toLocaleString('de')} EP` : t('sheet.xpMaxLevel')]]),
                ].map(([label, from, to]) => (
                  <tr key={label} className="border-t border-parchment-300/70 dark:border-night-700">
                    <td className="py-1.5 font-semibold">{label}</td>
                    <td className="py-1.5 text-center tabular-nums text-parchment-700 dark:text-parchment-400">{from}</td>
                    <td className="py-1.5 text-center">→</td>
                    <td className={`py-1.5 text-center font-bold tabular-nums ${from !== to ? 'text-emerald-800 dark:text-emerald-300' : ''}`}>{to}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('levelUp.hint')}</p>
          <div className="flex justify-between gap-2 border-t border-parchment-300/70 pt-4 dark:border-night-700">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn-primary" onClick={apply} disabled={!ok}>
              <ArrowBigUpDash className="h-4 w-4" />
              {t('levelUp.apply', { n })}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
