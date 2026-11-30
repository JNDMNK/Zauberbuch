import { useState } from 'react';
import type { StoryMapDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useLiveEvent, useLiveEventRaw } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { MapViewer } from './MapViewer';

/** Öffnet eine vom DM gezeigte Karte bei allen Mitgliedern groß; Nebel und Markierungen aktualisieren sich live */
export function MapPresenter() {
  const { user } = useAuth();
  const [shown, setShown] = useState<{ storyId: string; map: StoryMapDto } | null>(null);
  const fetchMap = (storyId: string, mapId: string) =>
    api.maps(storyId).then((r) => {
      const map = r.maps.find((m) => m.id === mapId);
      setShown(map ? { storyId, map } : null);
    }, () => undefined);
  useLiveEventRaw((e) => {
    if (e.type !== 'map_show' || !user || e.by === user.id) return;
    void fetchMap(e.storyId, e.mapId);
  });
  useLiveEvent((e) => e.type === 'maps' && !!shown && e.storyId === shown.storyId, () => shown && void fetchMap(shown.storyId, shown.map.id));
  if (!shown) return null;
  return (
    <Modal open onClose={() => setShown(null)} title={shown.map.name} size="max-w-6xl">
      <MapViewer map={shown.map} manage={false} onChange={(m) => setShown((s) => (s ? { ...s, map: m } : s))} />
    </Modal>
  );
}
