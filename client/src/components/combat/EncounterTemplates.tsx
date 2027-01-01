import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookmarkPlus, Check, Trash2 } from 'lucide-react';
import type { EncounterDto, EncounterTemplateDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

/** DM: Begegnungsvorlagen – Monstergruppen des Kampfs speichern und in andere Kämpfe übernehmen */
export function EncounterTemplatesDialog({ enc, onClose, onDone }: { enc: EncounterDto; onClose: () => void; onDone: (e: EncounterDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [list, setList] = useState<EncounterTemplateDto[] | null>(null);
  const [name, setName] = useState(enc.name);
  const [busy, setBusy] = useState(false);
  const foes = enc.combatants.filter((c) => c.kind !== 'character' && !c.companion);
  useEffect(() => {
    api.encounterTemplates().then((r) => setList(r.templates), (err) => (toast.error(errorMessage(t, err)), setList([])));
  }, [t, toast]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('encTemplates.title')} size="max-w-xl">
      <div className="space-y-4" data-testid="encounter-templates">
        <form
          className="parchment space-y-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await api.saveEncounterTemplate(enc.id, name.trim());
              setList((l) => [r.template, ...(l ?? []).filter((x) => x.id !== r.template.id)]);
              toast.success(t('encTemplates.saved', { name: r.template.name }));
            });
          }}
        >
          <p className="text-sm font-semibold">{t('encTemplates.saveTitle')}</p>
          {foes.length === 0 ? (
            <p className="text-sm italic">{t('encTemplates.noFoes')}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <input className="input min-w-0 flex-1" value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} aria-label={t('encTemplates.name')} placeholder={t('encTemplates.name')} />
              <button type="submit" className="btn-secondary" disabled={busy || !name.trim()}>
                <BookmarkPlus className="h-4 w-4" />
                {t('encTemplates.save')}
              </button>
            </div>
          )}
        </form>
        <div className="space-y-2">
          <p className="label">{t('encTemplates.use')}</p>
          {!list ? (
            <Spinner className="h-5 w-5" />
          ) : list.length === 0 ? (
            <p className="text-sm italic">{t('encTemplates.empty')}</p>
          ) : (
            list.map((tp) => (
              <div key={tp.id} className="parchment flex flex-wrap items-center gap-3 p-3" data-testid="encounter-template">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{tp.name}</p>
                  <p className="text-xs text-parchment-700 dark:text-parchment-400">{tp.groups.map((g) => `${g.count}× ${g.name}${g.allied ? ` (${t('encTemplates.ally')})` : ''}`).join(' · ')}</p>
                </div>
                <button
                  type="button"
                  className="btn-secondary !py-1"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      onDone((await api.useEncounterTemplate(enc.id, tp.id)).encounter);
                      toast.success(t('encTemplates.added', { name: tp.name }));
                    })
                  }
                >
                  <Check className="h-4 w-4" />
                  {t('encTemplates.add')}
                </button>
                <button
                  type="button"
                  className="btn-icon h-8 w-8 text-red-700 dark:text-red-400"
                  disabled={busy}
                  aria-label={`${t('common.delete')}: ${tp.name}`}
                  onClick={() => window.confirm(t('encTemplates.confirmDelete', { name: tp.name })) && void run(async () => (await api.deleteEncounterTemplate(tp.id), setList((l) => l?.filter((x) => x.id !== tp.id) ?? null)))}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('encTemplates.hint')}</p>
      </div>
    </Modal>
  );
}
