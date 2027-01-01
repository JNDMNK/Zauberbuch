import { useTranslation } from 'react-i18next';
import type { CombatNotice } from '@zauberbuch/shared';
import { useToast } from '../../context/ToastContext';

/** Meldungen des Servers (Initiative, abgelaufene Zustände, Konzentration) anzeigen */
export function useCombatNotices() {
  const { t } = useTranslation();
  const toast = useToast();
  return (notices?: CombatNotice[]) => {
    for (const n of notices ?? []) {
      const spell = 'note' in n && n.note ? ` (${n.note})` : '';
      if (n.type === 'expired') toast.success(t('combat.notice.expired', { name: n.name, condition: t(`combat.conditions.${n.condition}`) + spell }));
      else if (n.type === 'zoneExpired') toast.success(t('combat.notice.zoneExpired', { name: n.name || t(`maps.templateShapes.${n.shape}`) }));
      else if (n.type === 'initiative') {
        if (n.rolls.length === 0) toast.show(t('combat.initiativeNone'));
        else toast.show(`${t('combat.initiativeRolled')}: ${n.rolls.map((r) => `${r.name} ${r.total} (${r.roll}${r.bonus ? (r.bonus > 0 ? `+${r.bonus}` : r.bonus) : ''})`).join(', ')}`);
      } else if (n.type === 'recharge') (n.success ? toast.success : toast.show)(t(n.success ? 'combat.notice.recharged' : 'combat.notice.notRecharged', { name: n.name, ability: n.ability, roll: n.roll }));
      else if (n.type === 'event') toast.show(n.names.length ? t('combatEvents.toastArrived', { title: n.name, names: n.names.join(', ') }) : t('combatEvents.toastDue', { title: n.name }));
      else if (n.type === 'concentrationCheck') toast.show(t('combat.notice.concentrationCheck', { name: n.name, dc: n.dc, spell }));
      else if (n.type === 'concentrationLost') toast.show(t('combat.notice.concentrationLost', { name: n.name, spell }));
      else if (n.type === 'wildShapeEnded') toast.show(t('combat.notice.wildShapeEnded', { name: n.name, form: n.note }));
      else if (n.type === 'concentrationRoll') {
        if (n.roll === null) toast.show(t('combat.notice.concentrationRequested', { name: n.name, dc: n.dc, spell }));
        else (n.success ? toast.success : toast.error)(t(n.success ? 'combat.notice.concentrationKept' : 'combat.notice.concentrationFailed', { name: n.name, dc: n.dc, total: n.total, spell }));
      }
      else if (n.type === 'deathSave') {
        const text = t(`deathSaves.results.${n.result}`, { name: n.name, roll: n.roll, successes: n.successes, failures: n.failures });
        if (n.result === 'revived' || n.result === 'stable' || n.result === 'success') toast.success(text);
        else if (n.result === 'dead' || n.result === 'critFailure') toast.error(text);
        else toast.show(text);
      }
    }
  };
}
