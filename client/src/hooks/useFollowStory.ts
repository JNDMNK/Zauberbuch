import { useEffect } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useActiveStory } from './useActiveStory';

/**
 * Wer in der Geschichten-Ansicht eine andere Geschichte öffnet, wechselt damit überall (Kopfzeile, Kampf, Charakterbogen).
 * In der Ansicht „Allgemein“ bleibt es bei „Allgemein“. Reagiert nur auf die geöffnete Geschichte, nicht auf den Umschalter.
 */
export function useFollowStory(storyId: string | undefined) {
  const { user, setUser } = useAuth();
  const { stories } = useActiveStory();
  const known = !!storyId && !!stories?.some((s) => s.id === storyId);
  useEffect(() => {
    if (!known || !storyId || !user?.activeStoryId || user.activeStoryId === storyId) return;
    api.setActiveStory(storyId).then((r) => setUser(r.user), () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId, known]);
}
