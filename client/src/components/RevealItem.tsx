import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react';
import { localized } from '@zauberbuch/shared';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useToast } from '../context/ToastContext';
import { ConfirmDialog } from './ConfirmDialog';

/** DM: unbekannten magischen Gegenstand für alle Spieler einer Geschichte aufdecken oder wieder verbergen */
export function RevealItem({ item, storyId, compact = false, onDone }: { item: { id: string; name: string; nameEn: string; unknown: boolean; unknownName: string; unknownNameEn: string }; storyId: string; compact?: boolean; onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const names = { name: localized(item.name, item.nameEn, i18n.language), unknown: localized(item.unknownName, item.unknownNameEn, i18n.language) };
  const key = item.unknown ? 'reveal' : 'hide';
  const run = async () => {
    setBusy(true);
    try {
      await api.revealItem(item.id, storyId, item.unknown);
      toast.success(t(`items.${key}Done`, names));
      setAsk(false);
      onDone();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className={`${item.unknown ? 'btn-primary' : 'btn-ghost'} ${compact ? '!px-2 !py-0.5 text-xs' : '!px-3 !py-1 text-sm'}`} onClick={() => setAsk(true)} aria-label={`${t(`items.${key}`)}: ${names.name}`}>
        {item.unknown ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        {t(`items.${key}`)}
      </button>
      <ConfirmDialog open={ask} danger={false} title={t(`items.${key}Title`)} message={t(`items.${key}Text`, names)} confirmLabel={t(`items.${key}`)} busy={busy} onConfirm={run} onCancel={() => setAsk(false)} />
    </>
  );
}
