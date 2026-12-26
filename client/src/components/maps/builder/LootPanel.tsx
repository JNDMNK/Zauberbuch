import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Package } from 'lucide-react';
import { containerEmpty, type PlanLoot } from '@zauberbuch/shared';
import { Modal } from '../../Modal';
import { useLootSuggestions } from '../../party/LootItemInput';
import { ContainerFields, coinText, filledItems, type ContainerDraft } from '../Containers';

export const emptyLoot = (id: string, name: string): PlanLoot => ({ id, name, note: '', coins: { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }, items: [], rev: null });

/** gewählte Truhe (Fass, Schrank …): was darin liegt; onEdit öffnet das Fenster zum Befüllen */
export function LootPanel({ loot, onEdit }: { loot: PlanLoot; onEdit: () => void }) {
  const { t } = useTranslation();
  const what = [coinText(t, loot.coins), ...loot.items.map((i) => (i.qty > 1 ? `${i.qty}× ${i.name}` : i.name))].filter(Boolean);
  return (
    <section className="shrink-0 space-y-1.5 rounded-lg border border-parchment-400/60 p-2 text-sm dark:border-night-700" aria-label={t('maps.container.container')} data-testid="loot-panel">
      <p role="status" className="line-clamp-2">{what.length ? `${loot.name}: ${what.join(', ')}` : t('maps.builder.loot.empty')}</p>
      <button type="button" className="btn-secondary min-h-11 w-full" onClick={onEdit}>
        <Package className="h-4 w-4" />
        {t(containerEmpty(loot) ? 'maps.builder.loot.fill' : 'maps.builder.loot.edit')}
      </button>
    </section>
  );
}

export function LootDialog({ storyId, loot, onSave, onClose }: { storyId: string; loot: PlanLoot; onSave: (l: PlanLoot) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState<ContainerDraft>(loot);
  const suggest = useLootSuggestions(storyId);
  const save = (e: FormEvent) => {
    e.preventDefault();
    onSave({ ...loot, name: v.name.trim(), note: v.note.trim(), coins: v.coins, items: filledItems(v.items) });
  };
  return (
    <Modal open onClose={onClose} title={loot.name} size="max-w-2xl">
      <form className="space-y-4" onSubmit={save} data-testid="loot-dialog">
        <ContainerFields value={v} suggest={suggest} onChange={(p) => setV((x) => ({ ...x, ...p }))} />
        <p className="text-sm">{t('maps.builder.loot.hint')}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary min-h-11" disabled={!v.name.trim()}>
            {t('maps.container.apply')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
