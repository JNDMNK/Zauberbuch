import { EffectsBox } from './Effects';
import { ConcentrationBanner } from './Casting';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowBigUpDash, Crosshair, ExternalLink, Plus, Star, Trash2 } from 'lucide-react';
import { OptionListField, type OptionGroup } from './OptionListField';
import { Modal } from '../Modal';
import { CatalogCard } from '../catalog/CatalogCard';
import {
  ABILITIES,
  TOOL_TYPES,
  type CatalogItemDto,
  MAX_ATTACKS,
  SKILLS,
  abilityModifier,
  attackBonus,
  formatModifier,
  initiative,
  levelForXp,
  xpForNextLevel,
  passivePerception,
  proficiencyBonus,
  proficiencyBonusForLevel,
  savingThrowBonus,
  skillBonus,
  type SheetAttack,
  localized,
  looksLikeAmmo,
  recoverAmmo,
} from '@zauberbuch/shared';
import { useContentLabels } from '../wiki/WikiLinks';
import { ResourcesBox, RestButtons } from './RestPanel';
import { AttackRollButton } from './AttackRoll';
import { WildShapeBanner } from './CompanionsTab';
import { useSheet } from './SheetContext';
import { useToast } from '../../context/ToastContext';
import { errorMessage } from '../../lib/errors';
import { TOOL_ALIASES } from '../../lib/tools';
import { LevelUpDialog } from './LevelUpDialog';
import { Box, CheckField, Computed, NF, ProfToggle, TA, TF } from './fields';

/** Erfahrungspunkte mit automatisch berechneter Schwelle für die nächste Stufe */
function ExperienceField({ onLevelUp }: { onLevelUp: () => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { sheet, readOnly, milestone } = useSheet();
  const { level, xp } = sheet.identity;
  const next = xpForNextLevel(level);
  const target = Math.min(20, level + 1);
  const reachable = Math.min(20, levelForXp(xp));
  // Meilensteine statt EP: nur eine Freigabe des DM zählt
  const byXp = !milestone.active && reachable > level;
  const byMilestone = (milestone.level ?? 0) > level;
  const grant = (lvl: number | null) =>
    milestone.grant(lvl).then(
      () => toast.success(lvl ? t('sheet.milestoneGranted', { level: lvl }) : t('sheet.milestoneRevoked')),
      (err) => toast.error(errorMessage(t, err)),
    );
  return (
    <div className="col-span-2">
      {milestone.active ? (
        <div>
          <output className="sheet-input block !border-dashed text-parchment-800 dark:text-parchment-300" title={t('milestone.sheetNone')}>
            {t('milestone.sheetValue')}
          </output>
          <span className="sheet-label">{t('milestone.sheetLabel')}</span>
        </div>
      ) : (
      <div className="flex items-start gap-1">
        <NF path={['identity', 'xp']} label={t('sheet.xp')} min={0} className="flex-1" />
        <span className="pt-2 text-parchment-600">/</span>
        <div className="flex-1">
          <output className="sheet-input block !border-dashed text-center tabular-nums text-parchment-800 dark:text-parchment-300" title={t('sheet.computed')}>
            {next === null ? t('sheet.xpMaxLevel') : next.toLocaleString(i18n.language)}
          </output>
          <span className="sheet-label">{t('sheet.xpNext')}</span>
        </div>
      </div>
      )}
      {/* Ein Hinweis für den Stufenaufstieg: genug EP oder vom DM freigegebener Meilenstein */}
      {level < 20 && (byXp || byMilestone) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-amber-100 px-2 py-1 text-sm text-amber-900 print:hidden dark:bg-amber-950 dark:text-amber-200" role="status">
          <span>
            {byXp
              ? reachable > target
                ? t('sheet.levelUpReadyMore', { level: reachable, more: reachable - target })
                : t('sheet.levelUpReady', { level: target })
              : t('sheet.levelUpMilestone', { level: target })}
          </span>
          {!readOnly && (
            <button type="button" className="inline-flex items-center gap-1 font-semibold underline" onClick={onLevelUp}>
              <ArrowBigUpDash className="h-4 w-4" />
              {t('sheet.levelUpOpen', { level: target })}
            </button>
          )}
          {milestone.isStoryDm && !readOnly && byMilestone && !byXp && (
            <button type="button" className="text-xs underline opacity-80" onClick={() => grant(null)}>
              {t('sheet.milestoneRevoke')}
            </button>
          )}
        </div>
      )}
      {/* Dungeon Master der Geschichte mit eigenem Bogen: Aufstieg ohne genug EP (Meilenstein); fremde Bögen: Leiste oben */}
      {level < 20 && milestone.active && milestone.isStoryDm && !readOnly && !byXp && !byMilestone && (
        <button
          type="button"
          className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-parchment-700 underline decoration-dotted underline-offset-2 hover:decoration-solid print:hidden dark:text-parchment-400"
          onClick={onLevelUp}
          title={t('sheet.milestoneHint')}
        >
          <ArrowBigUpDash className="h-3.5 w-3.5" />
          {t('sheet.milestoneSelf', { level: target })}
        </button>
      )}
    </div>
  );
}

export function IdentityHeader() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const { sheet, readOnly, milestone } = useSheet();
  const [levelUp, setLevelUp] = useState(false);
  // ?levelup=1 (Hinweis des DM oder Benachrichtigung): Aufstieg gleich öffnen, wenn er noch offen ist
  const asked = params.get('levelup') === '1';
  useEffect(() => {
    if (!asked) return;
    setParams((p) => (p.delete('levelup'), p), { replace: true });
    if (!readOnly && (milestone.level ?? 0) > sheet.identity.level) setLevelUp(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 lg:grid-cols-6">
      <TF path={['identity', 'classLevel']} label={t('sheet.classLevel')} className="col-span-2" />
      <div>
        <NF path={['identity', 'level']} label={t('sheet.level')} min={1} max={20} />
      </div>
      <TF path={['identity', 'playerName']} label={t('sheet.playerName')} />
      <ExperienceField onLevelUp={() => setLevelUp(true)} />
      <LevelUpDialog open={levelUp} onClose={() => setLevelUp(false)} />
      <TF path={['identity', 'background']} label={t('sheet.background')} className="col-span-2 sm:col-span-1 lg:col-span-3" />
      <TF path={['identity', 'race']} label={t('sheet.race')} className="col-span-2 lg:col-span-3" />
    </div>
  );
}

function AbilityColumn() {
  const { t, i18n } = useTranslation();
  const { sheet } = useSheet();
  return (
    <div className="flex flex-col gap-3">
      {ABILITIES.map((a) => (
        <div key={a} className="sheet-box flex flex-col items-center !px-2 !py-2">
          <span className="sheet-label w-full break-words text-center !text-[0.5625rem] hyphens-auto" lang={i18n.language}>
            {t(`sheet.ability.${a}`)}
          </span>
          <Computed value={formatModifier(abilityModifier(sheet.abilities[a]))} className="font-display text-3xl font-bold" />
          <NF path={['abilities', a]} min={1} max={30} className="w-16" inputClassName="!rounded-full !py-0.5 text-sm" />
        </div>
      ))}
    </div>
  );
}

function SavesAndSkills() {
  const { t } = useTranslation();
  const { sheet } = useSheet();
  const pb = proficiencyBonus(sheet);
  return (
    <div className="flex flex-col gap-3">
      <div className="sheet-box flex items-center gap-3 !py-2">
        <CheckField path={['inspiration']} label={<span className="sheet-label !text-xs">{t('sheet.inspiration')}</span>} />
      </div>
      <div className="sheet-box flex items-center gap-3 !py-2">
        <Computed
          value={formatModifier(pb)}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-parchment-700 font-display text-xl font-bold dark:border-parchment-400"
        />
        <div className="min-w-0 flex-1">
          <span className="sheet-label !text-xs">{t('sheet.proficiencyBonus')}</span>
          <ProficiencyOverride />
        </div>
      </div>
      <Box label={t('sheet.savingThrows')}>
        <ul className="space-y-1">
          {ABILITIES.map((a) => (
            <li key={a} className="flex items-center gap-2 text-sm">
              <ProfToggle path={['savingThrows', a]} allowExpertise={false} label={t(`sheet.ability.${a}`)} />
              <Computed value={formatModifier(savingThrowBonus(sheet, a))} className="w-7 text-right font-semibold" />
              <span>{t(`sheet.ability.${a}`)}</span>
            </li>
          ))}
        </ul>
      </Box>
      <Box label={t('sheet.skills')}>
        <ul className="space-y-1">
          {SKILLS.map(([k, a]) => (
            <li key={k} className="flex items-center gap-2 text-sm">
              <ProfToggle path={['skills', k]} label={t(`sheet.skill.${k}`)} />
              <Computed value={formatModifier(skillBonus(sheet, k))} className="w-7 text-right font-semibold" />
              <span className="truncate">
                {t(`sheet.skill.${k}`)} <span className="text-parchment-600 dark:text-parchment-500">({t(`sheet.abilityShort.${a}`)})</span>
              </span>
            </li>
          ))}
        </ul>
      </Box>
    </div>
  );
}

function ProficiencyOverride() {
  const { t } = useTranslation();
  const { sheet, set } = useSheet();
  const auto = proficiencyBonusForLevel(sheet.identity.level);
  return (
    <input
      type="number"
      min={0}
      max={10}
      className="sheet-input !py-0.5 text-sm"
      value={sheet.proficiencyBonusOverride ?? ''}
      placeholder={`${t('sheet.proficiencyAuto')} (${formatModifier(auto)})`}
      onChange={(e) => set(['proficiencyBonusOverride'], e.target.value === '' ? null : Math.max(0, Math.min(10, Number(e.target.value))))}
      aria-label={t('sheet.proficiencyBonus')}
    />
  );
}

function CombatBlock() {
  const { t } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const pips = (key: 'deathSuccesses' | 'deathFailures', label: string) => (
    <div className="flex flex-col items-start gap-1">
      <div className="flex gap-1.5">
        {[1, 2, 3].map((n) => {
          const on = sheet.combat[key] >= n;
          return (
            <button
              key={n}
              type="button"
              disabled={readOnly}
              onClick={() => set(['combat', key], sheet.combat[key] === n ? n - 1 : n)}
              className={`h-4 w-4 rounded-full border-2 ${on ? (key === 'deathSuccesses' ? 'border-emerald-700 bg-emerald-600' : 'border-red-800 bg-red-700') : 'border-parchment-600'}`}
              aria-label={`${label} ${n}`}
              aria-pressed={on}
            />
          );
        })}
      </div>
      <span className="sheet-label">{label}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-3">
        <Box label={t('sheet.ac')} className="!py-2">
          <TF path={['combat', 'ac']} align="center" inputClassName="font-display !text-2xl font-bold" maxLength={20} />
        </Box>
        <Box label={t('sheet.initiative')} className="!py-2">
          <div className="flex flex-col items-center">
            <Computed value={formatModifier(initiative(sheet))} className="font-display text-2xl font-bold" />
          </div>
        </Box>
        <Box label={t('sheet.speed')} className="!py-2">
          <TF path={['combat', 'speed']} align="center" inputClassName="font-display !text-2xl font-bold" maxLength={30} />
        </Box>
      </div>
      <NF path={['combat', 'initiativeBonus']} label={t('sheet.initiativeBonus')} min={-20} max={20} className="-mt-1" inputClassName="!py-0.5 text-sm" />
      <Box label={t('sheet.hpCurrent')}>
        <NF path={['combat', 'hpMax']} label={t('sheet.hpMax')} min={0} max={9999} inputClassName="!py-0.5 text-sm" />
        <NF path={['combat', 'hpCurrent']} min={-9999} max={9999} inputClassName="mt-2 font-display !text-4xl font-bold" />
      </Box>
      <Box label={t('sheet.hpTemp')}>
        <NF path={['combat', 'hpTemp']} min={0} max={9999} inputClassName="font-display !text-3xl font-bold" />
      </Box>
      <div className="grid grid-cols-2 gap-3">
        <Box label={t('sheet.hitDice')}>
          <TF path={['combat', 'hitDiceTotal']} label={t('sheet.hitDiceTotal')} align="center" inputClassName="!py-0.5 text-sm" maxLength={30} />
          <TF path={['combat', 'hitDiceCurrent']} label={t('sheet.hitDiceCurrent')} align="center" inputClassName="mt-1 font-display !text-xl font-bold" maxLength={30} />
        </Box>
        <Box label={t('sheet.deathSaves')}>
          {/* füllt den Platz über der Beschriftung, Zeilen mittig – Beschriftung bleibt im Kasten */}
          <div className="flex flex-1 flex-col justify-center gap-3 py-1">
            {pips('deathSuccesses', t('sheet.successes'))}
            {pips('deathFailures', t('sheet.failures'))}
          </div>
        </Box>
      </div>
      <WildShapeBanner />
      <ConcentrationBanner />
      <EffectsBox />
      <RestButtons />
      <ResourcesBox />
    </div>
  );
}

function Personality() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      {(['traits', 'ideals', 'bonds', 'flaws'] as const).map((k) => (
        <Box key={k}>
          <TA path={['personality', k]} label={t(`sheet.${k}`)} rows={4} />
        </Box>
      ))}
    </div>
  );
}

const emptyAttack = (): SheetAttack => ({ name: '', ability: 'none', proficient: false, bonus: 0, range: '', damage: '', damageType: '', description: '', ammo: '' });

function Attacks() {
  const { t } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const attacks = sheet.attacks;
  return (
    <Box label={t('sheet.attacks')}>
      <div className="overflow-x-auto">
        <table className="sheet-table min-w-[40rem]">
          <thead>
            <tr>
              <th className="w-[26%]">{t('sheet.attack.name')}</th>
              <th title={t('sheet.attack.proficient')}>{t('sheet.attack.proficient')}</th>
              <th>{t('sheet.attack.ability')}</th>
              <th>{t('sheet.attack.range')}</th>
              <th>{t('sheet.attack.extraBonus')}</th>
              <th>{t('sheet.attack.bonus')}</th>
              <th>{t('sheet.attack.damage')}</th>
              <th>{t('sheet.attack.damageType')}</th>
              {!readOnly && <th className="w-8 print:hidden" />}
            </tr>
          </thead>
          <tbody>
            {attacks.map((a, i) => (
              <AttackRow key={a.rid ?? i} index={i} attack={a} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 print:hidden">
        {!readOnly && attacks.length < MAX_ATTACKS && (
          <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => set(['attacks'], [...attacks, emptyAttack()])}>
            <Plus className="h-4 w-4" />
            {t('sheet.addAttack')}
          </button>
        )}
        <span className={`text-xs ${attacks.length >= MAX_ATTACKS ? 'text-amber-700 dark:text-amber-400' : 'text-parchment-700 dark:text-parchment-400'}`}>
          {t('sheet.attackCount', { count: attacks.length, max: MAX_ATTACKS })}
          {!readOnly && attacks.length > MAX_ATTACKS && <> · {t('sheet.attackLimitExceeded', { max: MAX_ATTACKS })}</>}
        </span>
      </div>
      <AmmoSpent />
    </Box>
  );
}

function AttackRow({ index, attack }: { index: number; attack: SheetAttack }) {
  const { t } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const p = (k: keyof SheetAttack) => ['attacks', index, k] as const;
  return (
    <>
      <tr>
        <td>
          <TF path={p('name')} />
        </td>
        <td className="text-center">
          <ProfToggle path={p('proficient')} allowExpertise={false} label={t('sheet.attack.proficient')} />
        </td>
        <td>
          <select className="sheet-input min-w-[4.5rem] !px-1" value={attack.ability} onChange={(e) => set(p('ability'), e.target.value)} aria-label={t('sheet.attack.ability')}>
            {(['none', ...ABILITIES] as const).map((a) => (
              <option key={a} value={a}>
                {t(`sheet.abilityShort.${a}`)}
              </option>
            ))}
          </select>
        </td>
        <td>
          <TF path={p('range')} align="center" maxLength={50} />
        </td>
        <td>
          <NF path={p('bonus')} min={-20} max={20} />
        </td>
        <td className="text-center font-semibold">
          <span className="inline-flex items-center gap-1">
            <Computed value={formatModifier(attackBonus(sheet, attack))} />
            {!readOnly && <AttackRollButton attack={attack} />}
          </span>
        </td>
        <td>
          <TF path={p('damage')} align="center" maxLength={50} />
        </td>
        <td>
          <TF path={p('damageType')} align="center" maxLength={50} />
        </td>
        {!readOnly && (
          <td rowSpan={2} className="align-middle print:hidden">
            <button
              type="button"
              className="btn-icon h-8 w-8 text-red-700 dark:text-red-400"
              onClick={() =>
                set(
                  ['attacks'],
                  sheet.attacks.filter((_, j) => j !== index),
                )
              }
              aria-label={`${t('sheet.remove')}: ${attack.name}`}
              title={t('sheet.remove')}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </td>
        )}
      </tr>
      <tr className="sheet-subrow">
        <td colSpan={8}>
          <div className="flex flex-wrap items-center gap-2">
            <TF path={p('description')} placeholder={t('sheet.attack.description')} maxLength={500} className="min-w-[12rem] flex-1" inputClassName="!text-sm italic" />
            <AmmoSelect index={index} attack={attack} />
          </div>
        </td>
      </tr>
    </>
  );
}

/** Munition für den Angriff: Auswahl aus dem Inventar (Munition zuerst); jeder Angriffswurf zieht 1 ab */
function AmmoSelect({ index, attack }: { index: number; attack: SheetAttack }) {
  const { t } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const names = [...new Set([...sheet.inventory, ...sheet.extraEquipment].map((i) => i.name.trim()).filter(Boolean))];
  const sorted = [...names.filter(looksLikeAmmo), ...names.filter((n) => !looksLikeAmmo(n))];
  if (readOnly && !attack.ammo) return null;
  if (!attack.ammo && sorted.length === 0) return null;
  const qty = [...sheet.inventory, ...sheet.extraEquipment].filter((i) => i.name.trim() === attack.ammo.trim()).reduce((n, i) => n + i.qty, 0);
  return (
    <label className="flex items-center gap-1 text-xs text-parchment-700 dark:text-parchment-400 print:hidden">
      <Crosshair className="h-3.5 w-3.5" />
      {t('ammo.label')}
      <select className="sheet-input !w-auto !px-1 !py-0 text-xs" value={attack.ammo} onChange={(e) => set(['attacks', index, 'ammo'], e.target.value)} aria-label={`${t('ammo.label')}: ${attack.name}`}>
        <option value="">{t('ammo.none')}</option>
        {attack.ammo && !sorted.includes(attack.ammo.trim()) && <option value={attack.ammo}>{attack.ammo}</option>}
        {sorted.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      {attack.ammo && <span className={qty === 0 ? 'font-semibold text-red-800 dark:text-red-300' : ''}>({qty})</span>}
    </label>
  );
}

/** Verschossene Munition: nach dem Kampf die Hälfte einsammeln (SRD) */
function AmmoSpent() {
  const { t } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const toast = useToast();
  if (sheet.ammoSpent.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-parchment-400 px-3 py-2 text-sm dark:border-night-700 print:hidden" data-testid="ammo-spent">
      <Crosshair className="h-4 w-4" />
      <span>{t('ammo.spent', { list: sheet.ammoSpent.map((a) => `${a.count}× ${a.name}`).join(', ') })}</span>
      {!readOnly && (
        <span className="ml-auto flex gap-2">
          <button
            type="button"
            className="btn-secondary !px-2 !py-1 text-xs"
            onClick={() => {
              const r = recoverAmmo(sheet);
              set([], r.sheet);
              toast.success(r.recovered.length ? t('ammo.recovered', { list: r.recovered.map((a) => `${a.count}× ${a.name}`).join(', ') }) : t('ammo.nothingRecovered'));
            }}
          >
            {t('ammo.recover')}
          </button>
          <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => set(['ammoSpent'], [])}>
            {t('ammo.discard')}
          </button>
        </span>
      )}
    </div>
  );
}

/**
 * Werkzeuge & Andere: Auswahl aus der Wiki-Ausrüstung (Gegenstands-Datenbank der Geschichte bzw. Standard), nach Art
 * gruppiert, mit Link zur Karte. Eine selbst angepasste Werkzeugliste der Geschichte liefert zusätzliche Einträge.
 */

function ToolsField({ tools }: { tools: string[] }) {
  const { t, i18n } = useTranslation();
  const { catalog } = useSheet();
  const [open, setOpen] = useState<CatalogItemDto | null>(null);
  const toolItems = catalog.filter((c) => c.category === 'tool');
  const byName = new Map(toolItems.map((c) => [c.name.toLocaleLowerCase('de'), c]));
  // Bezeichnungen der früheren Standardliste → Name im Wiki (damit alte Einträge verknüpft sind)
  const find = (value: string) => byName.get(value.toLocaleLowerCase('de')) ?? byName.get((TOOL_ALIASES[value] ?? '').toLocaleLowerCase('de'));
  // Anzeige in der gewählten Sprache, gespeichert wird der deutsche Name
  const labelFor = (value: string) => {
    const item = find(value);
    return item ? localized(item.name, item.nameEn, i18n.language) : value;
  };
  const sorted = (l: string[]) => [...l].sort((a, b) => labelFor(a).localeCompare(labelFor(b), i18n.language));
  // Einträge der Werkzeugliste der Geschichte, die es im Wiki nicht gibt, bleiben unter „Weitere“ wählbar
  const extra = tools.filter((x) => !find(x));
  const groups: OptionGroup[] = [
    ...TOOL_TYPES.map((tt) => ({ label: t(`catalog.toolTypes.${tt}`), options: sorted(toolItems.filter((c) => c.toolType === tt).map((c) => c.name)) })),
    { label: t('sheet.toolsOther'), options: sorted([...toolItems.filter((c) => !c.toolType).map((c) => c.name), ...extra]) },
  ];
  return (
    <>
      <OptionListField
        path={['proficiencies', 'tools']}
        label={t('sheet.tools')}
        options={[]}
        groups={groups}
        labelFor={labelFor}
        renderAction={(value) => {
          const item = find(value);
          return item ? (
            <button type="button" className="btn-icon h-7 w-7 shrink-0 print:hidden" onClick={() => setOpen(item)} title={t('catalog.openCard')} aria-label={`${t('catalog.openCard')}: ${item.name}`}>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          ) : null;
        }}
      />
      <Modal open={!!open} title={open ? t('catalog.categoriesOne.tool') : ''} onClose={() => setOpen(null)} size="max-w-md">
        {open && <CatalogCard item={open} />}
      </Modal>
    </>
  );
}

function Proficiencies() {
  const { languages, tools } = useSheet();
  const { t } = useTranslation();
  const labels = useContentLabels();
  return (
    <Box label={t('sheet.proficienciesLanguages')}>
      <div className="space-y-3">
        <div>
          <p className="sheet-label mb-1 text-center">{t('sheet.armor')}</p>
          <div className="flex flex-wrap justify-center gap-x-3 gap-y-1">
            <CheckField path={['proficiencies', 'armor', 'light']} label={t('sheet.armorLight')} />
            <CheckField path={['proficiencies', 'armor', 'medium']} label={t('sheet.armorMedium')} />
            <CheckField path={['proficiencies', 'armor', 'heavy']} label={t('sheet.armorHeavy')} />
            <CheckField path={['proficiencies', 'armor', 'shields']} label={t('sheet.shields')} />
          </div>
        </div>
        <div>
          <p className="sheet-label mb-1 text-center">{t('sheet.weapons')}</p>
          <div className="flex flex-wrap justify-center gap-x-3 gap-y-1">
            <CheckField path={['proficiencies', 'weapons', 'simple']} label={t('sheet.weaponsSimple')} />
            <CheckField path={['proficiencies', 'weapons', 'martial']} label={t('sheet.weaponsMartial')} />
            <CheckField path={['proficiencies', 'weapons', 'other']} label={t('sheet.weaponsOther')} />
          </div>
          <TF path={['proficiencies', 'otherWeapons']} label={t('sheet.otherWeapons')} className="mt-1" maxLength={500} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <OptionListField path={['proficiencies', 'languages']} label={t('sheet.languages')} options={languages} labelFor={labels.language} />
          <ToolsField tools={tools} />
        </div>
      </div>
    </Box>
  );
}

export function MainTab() {
  const { t } = useTranslation();
  const { sheet } = useSheet();
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="grid grid-cols-[7.25rem_minmax(0,1fr)] content-start gap-3 lg:col-span-4">
        <AbilityColumn />
        <SavesAndSkills />
        <div className="sheet-box col-span-2 flex items-center gap-3 !py-2">
          <Computed
            value={passivePerception(sheet)}
            className="flex h-10 w-12 items-center justify-center rounded-full border-2 border-parchment-700 font-display text-lg font-bold dark:border-parchment-400"
          />
          <div>
            <p className="sheet-label !text-xs">{t('sheet.passivePerception')}</p>
            <p className="text-xs text-parchment-700 dark:text-parchment-400">[{t('sheet.passiveHint')}]</p>
          </div>
        </div>
        <div className="col-span-2">
          <Proficiencies />
        </div>
      </div>
      <div className="grid grid-cols-1 content-start gap-4 lg:col-span-8 lg:grid-cols-2">
        <CombatBlock />
        <Personality />
        <div className="lg:col-span-2">
          <Attacks />
        </div>
        <div className="lg:col-span-2">
          <Box>
            <TA path={['features', 'classFeatures']} label={t('sheet.classFeatures')} rows={14} />
          </Box>
        </div>
      </div>
    </div>
  );
}

/**
 * Leiste oben am Bogen (außerhalb des schreibgeschützten Bereichs): Der Dungeon Master der Geschichte gibt beim Bogen
 * eines Spielers einen Meilenstein-Aufstieg frei oder nimmt die Freigabe zurück.
 */
export function MilestoneControl() {
  const { t } = useTranslation();
  const toast = useToast();
  const { sheet, milestone } = useSheet();
  const { level } = sheet.identity;
  const target = level + 1;
  const granted = (milestone.level ?? 0) > level;
  // nur in Geschichten mit Meilensteinen; eine ältere Freigabe lässt sich immer zurücknehmen
  if (!milestone.isStoryDm || level >= 20 || (!milestone.active && !granted)) return null;
  const grant = (lvl: number | null) =>
    milestone.grant(lvl).then(
      () => toast.success(lvl ? t('sheet.milestoneGranted', { level: lvl }) : t('sheet.milestoneRevoked')),
      (err) => toast.error(errorMessage(t, err)),
    );
  return granted ? (
    <span className="inline-flex items-center gap-2 rounded-md bg-amber-100 px-2 py-1 text-sm text-amber-900 print:hidden dark:bg-amber-950 dark:text-amber-200">
      <ArrowBigUpDash className="h-4 w-4" />
      {t('sheet.milestoneGrantedShort', { level: milestone.level })}
      <button type="button" className="underline" onClick={() => grant(null)}>
        {t('sheet.milestoneRevoke')}
      </button>
    </span>
  ) : (
    <button type="button" className="btn-secondary !py-1 text-sm print:hidden" onClick={() => grant(target)} title={t('sheet.milestoneHint')}>
      <ArrowBigUpDash className="h-4 w-4" />
      {t('sheet.milestoneGrant', { level: target })}
    </button>
  );
}

/** DM der Geschichte: Inspiration beim Bogen eines Spielers geben oder entziehen */
export function InspirationControl() {
  const { t } = useTranslation();
  const toast = useToast();
  const { sheet, milestone } = useSheet();
  if (!milestone.isStoryDm) return null;
  const toggle = async () => {
    const give = !sheet.inspiration;
    const reason = give ? (window.prompt(t('inspiration.reasonPrompt')) ?? null) : '';
    if (reason === null) return;
    try {
      await milestone.inspire(give, reason.trim());
      toast.success(t(give ? 'inspiration.granted' : 'inspiration.removed'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  return (
    <button type="button" className={`${sheet.inspiration ? 'btn-primary' : 'btn-secondary'} !py-1 text-sm print:hidden`} onClick={() => void toggle()} aria-pressed={sheet.inspiration} title={t('inspiration.hint')}>
      <Star className={`h-4 w-4 ${sheet.inspiration ? 'fill-current' : ''}`} />
      {sheet.inspiration ? t('inspiration.remove') : t('inspiration.give')}
    </button>
  );
}
