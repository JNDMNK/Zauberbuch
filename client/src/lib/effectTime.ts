import type { TFunction } from 'i18next';

/** „5 Std.“, „3 Tage 2 Std.“ */
export function effectTime(t: TFunction, hours: number): string {
  const days = Math.floor(hours / 24);
  const rest = hours - days * 24;
  return [days ? t('effects.days', { count: days }) : '', rest || !days ? t('effects.hours', { count: rest }) : ''].filter(Boolean).join(' ');
}
