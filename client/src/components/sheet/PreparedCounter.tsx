import { useTranslation } from 'react-i18next';
import { AlertTriangle, BookCheck } from 'lucide-react';
import { abilityModifier, classKey, parseClassLevels, spellPreparation, type SpellClass } from '@zauberbuch/shared';
import { autoCantrips } from '../../lib/levelUp';
import { spellClassOf } from '../wiki/ClassSpells';
import { useSheet } from './SheetContext';

/** „Vorbereitet 5 von 7“ bzw. „Bekannte Zauber 6 von 6“ und Zaubertricks nach SRD – mit Warnung bei zu vielen */
export function PreparedCounter() {
  const { t } = useTranslation();
  const { sheet } = useSheet();
  const sc = sheet.spellcasting;
  // Zauberklasse: „Klasse (Zauberwirken)“, sonst die erste zauberwirkende Klasse aus „Klasse & Stufe“
  const parts = parseClassLevels(sheet.identity.classLevel, sheet.identity.level).map((p) => ({ ...p, key: classKey(p.label.replace(/\s*\(.*\)\s*/, '')) }));
  const fromName = spellClassOf(t, sc.className) ?? (classKey(sc.className) as SpellClass | null);
  const key = fromName ?? (parts.find((p) => p.key && spellPreparation(p.key, p.level, 0))?.key as SpellClass | undefined) ?? null;
  if (!key || sc.ability === 'none') return null;
  const part = parts.find((p) => p.key === key);
  const classLevel = part?.level ?? (parts.length <= 1 ? sheet.identity.level : 0);
  const prep = spellPreparation(key, classLevel, abilityModifier(sheet.abilities[sc.ability]));
  const cantripMax = autoCantrips(key, classLevel);
  if (!prep && cantripMax === null) return null;
  // Bonuszauber (Volk, Domäne, Schwur …) zählen nicht mit
  const counted = sc.spells.filter((s) => s.name.trim() && !s.extra);
  const leveled = counted.filter((s) => s.level >= 1);
  const count = prep?.kind === 'prepared' ? leveled.filter((s) => s.prepared).length : leveled.length;
  const cantrips = counted.filter((s) => s.level === 0).length;
  const extras = sc.spells.filter((s) => s.name.trim() && s.extra).length;
  const over = (prep && count > prep.max) || (cantripMax !== null && cantrips > cantripMax);
  return (
    <div className={`flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border px-3 py-2 text-sm print:hidden ${over ? 'border-red-400 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200' : 'border-parchment-400/60 dark:border-night-700'}`} role="status">
      {over ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <BookCheck className="h-4 w-4 shrink-0" />}
      {prep && (
        <span>
          <strong className="tabular-nums">{t(prep.kind === 'prepared' ? 'prepared.prepared' : 'prepared.known', { count, max: prep.max })}</strong>
        </span>
      )}
      {cantripMax !== null && <span className="tabular-nums">{t('prepared.cantrips', { count: cantrips, max: cantripMax })}</span>}
      {extras > 0 && <span className="tabular-nums">{t('prepared.extras', { count: extras })}</span>}
      <span className="flex-1 text-xs opacity-80">
        {over ? t('prepared.over') : prep?.kind === 'prepared' ? t('prepared.hintPrepared', { cls: t(`class.${key}`), level: classLevel }) : t('prepared.hintKnown', { cls: t(`class.${key}`), level: classLevel })}
      </span>
    </div>
  );
}
