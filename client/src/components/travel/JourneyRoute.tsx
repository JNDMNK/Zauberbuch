import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { Map as MapIcon, Route } from 'lucide-react';
import type { JourneyDto, StoryMapDto, TravelStateDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { ShowOnDisplayButton } from '../display/DisplayControls';
import { Checkbox, Spinner } from '../ui';
import { RouteDialog } from './RouteDialog';

/** Reise → Weg auf der Karte: einzeichnen, Karte öffnen, auf den Fernseher bringen (Spieler: nur öffnen) */
export function JourneyRoute({ j, storyId, editable, busy, save }: { j: JourneyDto; storyId: string; editable: boolean; busy: boolean; save: (patch: Parameters<typeof api.updateJourney>[1]) => Promise<TravelStateDto | null> }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { pathname } = useLocation();
  const [maps, setMaps] = useState<StoryMapDto[] | null>(null);
  const [loading, setLoading] = useState(false);
  if (!j.mapId && !editable) return null;
  const draw = async () => {
    setLoading(true);
    try {
      setMaps((await api.maps(storyId)).maps);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-parchment-300/70 pt-3 dark:border-night-700" data-testid="journey-route">
      {editable && (
        <button type="button" className="btn-secondary text-sm" disabled={busy || loading} onClick={() => void draw()}>
          {loading ? <Spinner className="h-4 w-4" /> : <Route className="h-4 w-4" />}
          {t(j.mapId ? 'travel.route.edit' : 'travel.route.draw')}
        </button>
      )}
      {j.mapId && (
        <Link className="btn-ghost text-sm" to={pathname.startsWith('/dm/') ? `/dm/${storyId}/maps?map=${j.mapId}` : `/board/${storyId}?tab=maps&map=${j.mapId}`}>
          <MapIcon className="h-4 w-4" />
          {t('travel.route.open')}
        </Link>
      )}
      {editable && j.mapId && <ShowOnDisplayButton storyId={storyId} state={{ kind: 'map', id: j.mapId }} />}
      {editable && j.mapId && <Checkbox label={t('travel.route.ahead')} checked={j.routeAhead} onChange={(v) => void save({ routeAhead: v })} />}
      {maps && <RouteDialog j={j} maps={maps} onClose={() => setMaps(null)} onSave={save} onMap={(m) => setMaps((l) => l?.map((x) => (x.id === m.id ? m : x)) ?? null)} />}
    </div>
  );
}
