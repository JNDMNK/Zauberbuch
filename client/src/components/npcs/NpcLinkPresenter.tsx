import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { NpcDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { NpcDetail } from './NpcsPanel';

/** Öffnet NPC-Verweise @[Name] aus beliebigem Markdown (Infotafel, Chat, DM-Notizen) als Fenster */
export function NpcLinkPresenter() {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const location = useLocation();
  const [shown, setShown] = useState<{ npc: NpcDto; storyId: string; manage: boolean } | null>(null);
  useEffect(() => {
    const onOpen = async (e: Event) => {
      const name = String((e as CustomEvent<{ name: string }>).detail?.name ?? '').trim();
      // Geschichte: aus der Adresse (/board/:id) oder die aktive Geschichte
      const storyId = /^\/board\/([^/?#]+)/.exec(location.pathname)?.[1] ?? user?.activeStoryId ?? null;
      if (!name || !storyId || storyId === 'trash') return void toast.show(t('npcs.linkUnknown', { name }));
      try {
        const r = await api.npcs(storyId);
        const npc = r.npcs.find((n) => n.name.toLocaleLowerCase() === name.toLocaleLowerCase());
        if (!npc) return void toast.show(t('npcs.linkUnknown', { name }));
        setShown({ npc, storyId, manage: r.canManage });
      } catch {
        toast.show(t('npcs.linkUnknown', { name }));
      }
    };
    window.addEventListener('zb-open-npc', onOpen);
    return () => window.removeEventListener('zb-open-npc', onOpen);
  }, [location.pathname, user?.activeStoryId, t, toast]);
  if (!shown) return null;
  return <NpcDetail npc={shown.npc} storyId={shown.storyId} manage={shown.manage} readOnly={false} onClose={() => setShown(null)} onChange={(npc) => setShown((s) => (s ? { ...s, npc } : s))} />;
}
