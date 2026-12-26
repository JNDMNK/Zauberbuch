import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy } from 'lucide-react';
import type { StoryMapDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

/** Karte kopieren, z. B. dieselbe Taverne nach dem Brand oder das nächste Stockwerk mit gleichem Grundriss */
export function DuplicateDialog({ map, onDone, onClose }: { map: StoryMapDto; onDone: (copy: StoryMapDto) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [name, setName] = useState(() => t('maps.duplicate.copyOf', { name: map.name }).slice(0, 100));
  const [loot, setLoot] = useState(true);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      onDone((await api.duplicateMap(map.id, { name: name.trim(), loot })).map);
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} title={t('maps.duplicate.title')} size="max-w-md">
      <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), void run())}>
        <label className="block">
          <span className="label">{t('maps.builder.name')}</span>
          <input className="input" autoFocus required value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex min-h-11 items-center gap-2.5">
          <input type="checkbox" className="h-4 w-4 shrink-0" checked={loot} onChange={(e) => setLoot(e.target.checked)} />
          {t('maps.duplicate.loot')}
        </label>
        <p className="text-sm">{t('maps.duplicate.hint')}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary min-h-11" disabled={busy || !name.trim()}>
            {busy ? <Spinner className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {t('maps.duplicate.do')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
