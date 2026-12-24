import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useActiveStory } from '../hooks/useActiveStory';
import { PageSpinner } from '../components/ui';

/**
 * Einstieg nach dem Anmelden und über das Logo: DMs landen in ihrer Geschichte, Spieler beim eigenen Bogen,
 * alle anderen bei den Zaubern.
 */
export function StartPage() {
  const { user } = useAuth();
  const { story, stories } = useActiveStory();
  const [to, setTo] = useState<string | null>(null);
  useEffect(() => {
    if (!stories) return;
    if (story?.role === 'dm') return setTo(`/dm/${story.id}`);
    let stop = false;
    api.characters().then(
      ({ characters }) => {
        if (stop) return;
        const own = story ? characters.filter((c) => c.story?.id === story.id) : characters;
        const led = stories.find((s) => s.role === 'dm');
        if (own.length === 1) setTo(`/characters/${own[0].id}`);
        else if (own.length > 1) setTo('/characters');
        else if (story) setTo(`/board/${story.id}`);
        else setTo(led ? `/dm/${led.id}` : '/');
      },
      () => !stop && setTo('/'),
    );
    return () => void (stop = true);
  }, [user?.id, story, stories]);
  return to ? <Navigate to={to} replace /> : <PageSpinner />;
}
