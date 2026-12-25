import { useTranslation } from 'react-i18next';
import { Signpost } from 'lucide-react';

/** gewählte Treppe, Leiter oder Falltür: auf welche Karte sie führt; onEdit öffnet die Auswahl */
export function LinkPanel({ target, onEdit }: { /** Name der Zielkarte, null = noch keine */ target: string | null; onEdit: () => void }) {
  const { t } = useTranslation();
  return (
    <section className="shrink-0 space-y-1.5 rounded-lg border border-parchment-400/60 p-2 text-sm dark:border-night-700" aria-label={t('maps.link.link')} data-testid="link-panel">
      <p role="status">{target === null ? t('maps.link.unlinked') : t('maps.link.leadsTo', { name: target })}</p>
      <button type="button" className="btn-secondary min-h-11 w-full" onClick={onEdit}>
        <Signpost className="h-4 w-4" />
        {t(target === null ? 'maps.link.setTarget' : 'maps.link.changeTarget')}
      </button>
    </section>
  );
}
