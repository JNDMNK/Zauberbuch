import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Heart, PawPrint, Plus, Trash2, Undo2 } from 'lucide-react';
import {
  ABILITIES,
  COMPANION_KINDS,
  SRD_BEASTS,
  abilityModifier,
  applyWildShapeHp,
  beastAllowed,
  companionFromBeast,
  druidInfo,
  endWildShape,
  formatCr,
  formatModifier,
  srdBeast,
  startWildShape,
  wildShapeLimits,
  type BeastAttack,
  type SheetCompanion,
} from '@zauberbuch/shared';
import { useToast } from '../../context/ToastContext';
import { BeastAttackButton } from './AttackRoll';
import { Box, CheckField, NF, TF } from './fields';
import { useSheet, type Path } from './SheetContext';

const lang = (l: string) => (l.startsWith('en') ? 'en' : 'de');

/** Hinweis oben im Bogen, solange die Tiergestalt aktiv ist */
export function WildShapeBanner() {
  const { t } = useTranslation();
  const { sheet } = useSheet();
  const ws = sheet.wildShape;
  if (!ws.active) return null;
  return (
    <Link to="?tab=companions" className="flex items-center gap-2 rounded-lg border border-emerald-600/50 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-100 print:hidden" data-testid="wild-shape-banner">
      <PawPrint className="h-4 w-4" />
      <span>{t('companions.wildShape.banner', { form: ws.form, hp: ws.hpCurrent, max: ws.hpMax, ac: ws.ac })}</span>
    </Link>
  );
}

/** Schaden oder Heilung als Zahl eingeben */
function HpAdjust({ onApply, label }: { onApply: (delta: number) => void; label: string }) {
  const { t } = useTranslation();
  const [v, setV] = useState('');
  const n = Math.abs(parseInt(v, 10));
  const ok = Number.isFinite(n) && n > 0;
  return (
    <div className="flex items-center gap-1 print:hidden">
      <input className="sheet-input !w-16 text-center" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d]/g, ''))} aria-label={label} placeholder="0" />
      <button type="button" className="btn-secondary !px-2 !py-1 text-xs" disabled={!ok} onClick={() => (onApply(-n), setV(''))}>
        {t('companions.damage')}
      </button>
      <button type="button" className="btn-ghost !px-2 !py-1 text-xs" disabled={!ok} onClick={() => (onApply(n), setV(''))}>
        <Heart className="h-3.5 w-3.5" />
        {t('companions.heal')}
      </button>
    </div>
  );
}

function AttackList({ base, attacks, owner }: { base: Path; attacks: BeastAttack[]; owner: string }) {
  const { t } = useTranslation();
  const { set, readOnly } = useSheet();
  return (
    <div className="space-y-1">
      <p className="sheet-label">{t('companions.attacks')}</p>
      {attacks.map((a, i) => (
        <div key={i} className="grid grid-cols-[1fr_3.5rem_6rem_1fr_auto] items-center gap-1">
          <TF path={[...base, i, 'name']} placeholder={t('sheet.attack.name')} maxLength={60} inputClassName="!text-sm" />
          <NF path={[...base, i, 'bonus']} min={-5} max={20} inputClassName="!text-sm" />
          <TF path={[...base, i, 'damage']} placeholder="1d6+2" align="center" maxLength={40} inputClassName="!text-sm" />
          <TF path={[...base, i, 'damageType']} placeholder={t('sheet.attack.damageType')} maxLength={30} inputClassName="!text-sm" />
          <span className="flex items-center">
            {!readOnly && <BeastAttackButton attack={a} owner={owner} />}
            {!readOnly && (
              <button type="button" className="btn-icon h-7 w-7 text-red-700 dark:text-red-400" onClick={() => set(base, attacks.filter((_, j) => j !== i))} aria-label={`${t('sheet.remove')}: ${a.name}`}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
        </div>
      ))}
      {!readOnly && attacks.length < 6 && (
        <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => set(base, [...attacks, { name: '', bonus: 0, damage: '', damageType: '' }])}>
          <Plus className="h-3.5 w-3.5" />
          {t('companions.addAttack')}
        </button>
      )}
    </div>
  );
}

function WildShapeSection() {
  const { t, i18n } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const toast = useToast();
  const info = druidInfo(sheet);
  const limits = wildShapeLimits(sheet.identity.level, info.moon);
  const ws = sheet.wildShape;
  const [choice, setChoice] = useState('');
  const uses = sheet.resources.find((r) => /tiergestalt|wild\s*shape/i.test(r.name));
  if (!info.druid && !ws.active) return null;
  const allowed = limits ? SRD_BEASTS.filter((b) => beastAllowed(b, limits)) : [];
  const l = lang(i18n.language);
  return (
    <Box label={t('companions.wildShape.title')} labelTop className="space-y-3" >
      {ws.active ? (
        <div className="space-y-3" data-testid="wild-shape-active">
          <div className="flex flex-wrap items-center gap-3">
            <PawPrint className="h-6 w-6 text-emerald-700 dark:text-emerald-400" />
            <span className="font-display text-xl font-bold">{ws.form}</span>
            <span className="text-sm">{t('companions.ac')} {ws.ac}</span>
            <span className="text-sm">{ws.speed}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-display text-2xl font-bold" data-testid="wild-shape-hp">
              {ws.hpCurrent} / {ws.hpMax} {t('companions.hp')}
            </span>
            {!readOnly && (
              <HpAdjust
                label={t('companions.wildShape.hpAdjust')}
                onApply={(d) => {
                  const r = applyWildShapeHp(sheet, d);
                  set([], r.sheet);
                  if (r.reverted) toast.show(t('companions.wildShape.reverted', { form: ws.form, hp: r.sheet.combat.hpCurrent }));
                }}
              />
            )}
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-sm sm:grid-cols-6">
            {ABILITIES.map((a) => {
              const score = a === 'str' || a === 'dex' || a === 'con' ? ws[a] : sheet.abilities[a];
              return (
                <div key={a} className="rounded border border-parchment-400/60 px-1 py-1 dark:border-night-700">
                  <div className="sheet-label">{t(`sheet.abilityShort.${a}`)}</div>
                  <div className="font-semibold">
                    {score} ({formatModifier(abilityModifier(score))})
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('companions.wildShape.rules')}</p>
          <AttackList base={['wildShape', 'attacks']} attacks={ws.attacks} owner={ws.form} />
          {!readOnly && (
            <button type="button" className="btn-secondary" onClick={() => set([], endWildShape(sheet))}>
              <Undo2 className="h-4 w-4" />
              {t('companions.wildShape.end')}
            </button>
          )}
        </div>
      ) : !limits ? (
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('companions.wildShape.tooLow')}</p>
      ) : (
        <div className="space-y-2">
          <p className="text-sm">
            {t('companions.wildShape.limits', {
              cr: formatCr(limits.maxCr),
              hours: limits.hours,
              restrictions: [!limits.swim && t('companions.wildShape.noSwim'), !limits.fly && t('companions.wildShape.noFly')].filter(Boolean).join(', ') || t('companions.wildShape.noRestrictions'),
            })}
            {info.moon && ` ${t('companions.wildShape.moon')}`}
          </p>
          {uses && <p className="text-sm">{t('companions.wildShape.uses', { left: Math.max(0, uses.max - uses.used), max: uses.max })}</p>}
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <select className="input !w-auto" value={choice} onChange={(e) => setChoice(e.target.value)} aria-label={t('companions.wildShape.choose')}>
                <option value="">{t('companions.wildShape.choose')}</option>
                {allowed.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.name[l]} ({t('companions.cr')} {formatCr(b.cr)}, {b.hp} {t('companions.hp')})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-primary"
                disabled={!choice}
                onClick={() => {
                  const b = srdBeast(choice);
                  if (!b) return;
                  if (uses && uses.used >= uses.max) toast.show(t('companions.wildShape.noUsesLeft'));
                  set([], startWildShape(sheet, b, i18n.language));
                }}
              >
                <PawPrint className="h-4 w-4" />
                {t('companions.wildShape.start')}
              </button>
            </div>
          )}
        </div>
      )}
    </Box>
  );
}

function CompanionCard({ index, c }: { index: number; c: SheetCompanion }) {
  const { t } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const p = (...k: (string | number)[]): Path => ['companions', index, ...k];
  return (
    <section className="sheet-box space-y-3" data-testid="companion-card">
      <div className="flex flex-wrap items-end gap-2">
        <TF path={p('name')} label={t('companions.name')} className="min-w-[10rem] flex-1" inputClassName="font-display !text-lg font-bold" maxLength={60} />
        <div>
          <select className="sheet-input !w-auto" value={c.kind} onChange={(e) => set(p('kind'), e.target.value)} aria-label={t('companions.kind')}>
            {COMPANION_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`companions.kinds.${k}`)}
              </option>
            ))}
          </select>
          <p className="sheet-label">{t('companions.kind')}</p>
        </div>
        <NF path={p('ac')} label={t('companions.ac')} min={0} max={40} className="w-16" />
        <NF path={p('hpCurrent')} label={t('companions.hpCurrent')} min={-999} max={999} className="w-20" inputClassName="font-semibold" />
        <NF path={p('hpMax')} label={t('companions.hpMax')} min={0} max={999} className="w-16" />
        <TF path={p('speed')} label={t('companions.speed')} className="min-w-[8rem] flex-1" maxLength={80} />
        {!readOnly && (
          <button type="button" className="btn-icon h-8 w-8 text-red-700 dark:text-red-400" onClick={() => set(['companions'], sheet.companions.filter((_, j) => j !== index))} aria-label={`${t('sheet.remove')}: ${c.name}`}>
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      {!readOnly && <HpAdjust label={t('companions.hpAdjust', { name: c.name })} onApply={(d) => set(p('hpCurrent'), Math.max(0, Math.min(c.hpMax, c.hpCurrent + d)))} />}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {ABILITIES.map((a) => (
          <div key={a} className="text-center">
            <NF path={p('abilities', a)} min={1} max={30} inputClassName="!text-sm" />
            <p className="sheet-label">
              {t(`sheet.abilityShort.${a}`)} {formatModifier(abilityModifier(c.abilities[a]))}
            </p>
          </div>
        ))}
      </div>
      <AttackList base={p('attacks')} attacks={c.attacks} owner={c.name || t(`companions.kinds.${c.kind}`)} />
      <div>
        <CheckField path={p('fights')} label={t('companions.combat.fights')} />
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('companions.combat.fightsHint')}</p>
      </div>
      <TF path={p('notes')} placeholder={t('companions.notes')} maxLength={1000} inputClassName="!text-sm italic" />
    </section>
  );
}

/** Reiter „Begleiter“: Tiergestalt (Druide) sowie Tiergefährten, Vertraute, Reittiere und Beschworenes */
export function CompanionsTab() {
  const { t, i18n } = useTranslation();
  const { sheet, set, readOnly } = useSheet();
  const [template, setTemplate] = useState('');
  const [kind, setKind] = useState<SheetCompanion['kind']>('companion');
  const l = lang(i18n.language);
  const add = () => {
    const b = srdBeast(template);
    const c: SheetCompanion = b
      ? companionFromBeast(b, kind, i18n.language)
      : { name: '', kind, beast: null, ac: 10, hpMax: 1, hpCurrent: 1, speed: '', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, attacks: [], notes: '', fights: false };
    set(['companions'], [...sheet.companions, c]);
    setTemplate('');
  };
  return (
    <div className="space-y-4">
      <WildShapeSection />
      <Box label={t('companions.title')} labelTop>
        <div className="space-y-3">
          {sheet.companions.length === 0 && <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('companions.empty')}</p>}
          {sheet.companions.map((c, i) => (
            <CompanionCard key={c.rid ?? i} index={i} c={c} />
          ))}
          {!readOnly && sheet.companions.length < 10 && (
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <select className="input !w-auto" value={kind} onChange={(e) => setKind(e.target.value as SheetCompanion['kind'])} aria-label={t('companions.kind')}>
                {COMPANION_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`companions.kinds.${k}`)}
                  </option>
                ))}
              </select>
              <select className="input !w-auto" value={template} onChange={(e) => setTemplate(e.target.value)} aria-label={t('companions.template')}>
                <option value="">{t('companions.blank')}</option>
                {SRD_BEASTS.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.name[l]} ({t('companions.cr')} {formatCr(b.cr)})
                  </option>
                ))}
              </select>
              <button type="button" className="btn-primary" onClick={add}>
                <Plus className="h-4 w-4" />
                {t('companions.add')}
              </button>
            </div>
          )}
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('companions.srdNote')}</p>
        </div>
      </Box>
    </div>
  );
}
