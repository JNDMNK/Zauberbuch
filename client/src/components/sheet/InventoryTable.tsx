import { useTranslation } from 'react-i18next';
import { Gift, KeyRound, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Spinner } from '../ui';
import { itemsWeight, potionDice, takeOne, type SheetItem } from '@zauberbuch/shared';
import { useSheet } from './SheetContext';
import { NF } from './fields';
import { DrinkButton, DrinkDialog } from './Potions';
import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { catalogInventoryText, localized, type CatalogItemDto, type DamageType } from '@zauberbuch/shared';
import { Modal } from '../Modal';
import { OpenLetterButton } from '../letters/LetterView';
import { CatalogCard } from '../catalog/CatalogCard';
import { formatDice } from '../../lib/damage';
import { asLocale } from '../../lib/spellText';

/** Gegenstandsliste (Name, Anzahl, Gewicht) mit Teilgewicht */
export function InventoryTable({ listKey }: { listKey: 'inventory' | 'extraEquipment' }) {
  const { t, i18n } = useTranslation();
  const { sheet, set, readOnly, catalog, storyId, characterId, items: magic } = useSheet();
  const [givingId, setGivingId] = useState<string | null>(null);
  const canGive = listKey === 'inventory' && !readOnly && !!storyId && !!characterId;
  const formatDamage = useFormatDamage();
  const items: SheetItem[] = sheet[listKey];
  const giving = givingId === null ? -1 : items.findIndex((x) => x.rid === givingId);
  const listId = `catalog-${listKey}`;
  const [openRef, setOpenRef] = useState<string | null>(null);
  const [potion, setPotion] = useState<{ rid: string; name: string; dice: string } | null>(null);
  const shortName = (it: SheetItem) => it.name.split(' · ')[0].trim();
  /** Öffnet „Trinken“; undefined = kein Heiltrank */
  const drink = (it: SheetItem) => {
    const dice = readOnly ? null : potionDice(it, catalog, magic.data?.potions ?? []);
    const rid = it.rid;
    return dice && rid ? () => setPotion({ rid, name: shortName(it), dice }) : undefined;
  };
  const openItem = catalog.find((c) => c.id === openRef) ?? null;
  return (
    <div>
      {/* Vorschläge aus der Gegenstands-Datenbank (Name wie bei den Zaubern) */}
      <datalist id={listId}>
        {catalog.map((c) => (
          <option key={c.id} value={localized(c.name, c.nameEn, i18n.language)} label={`${c.category === 'tool' && c.toolType ? t(`catalog.toolTypes.${c.toolType}`) : t(`catalog.categoriesOne.${c.category}`)}${c.damage ? ` · ${formatDamage(c.damage)}` : ''}${c.ac ? ` · ${t('combat.acShort')} ${c.ac}` : ''}${c.strength ? ` · ${t('catalog.strengthShort')} ${c.strength}` : ''} · ${c.weight} lb${c.value ? ` · ${c.value}` : ''}`} />
        ))}
      </datalist>
      <Modal open={!!openItem} title={openItem ? t(`catalog.categoriesOne.${openItem.category}`) : ''} onClose={() => setOpenRef(null)} size="max-w-md">
        {openItem && <CatalogCard item={openItem} />}
      </Modal>
      {items[giving] && characterId && (
        <GiveItemDialog characterId={characterId} index={giving} item={items[giving]} onClose={() => setGivingId(null)} onDone={(inv) => (set(['inventory'], inv), setGivingId(null))} />
      )}
      {potion && <DrinkDialog name={potion.name} dice={potion.dice} take={(s) => takeOne(s, listKey, potion.rid)} onClose={() => setPotion(null)} />}
      <table className="sheet-table">
        <thead>
          <tr>
            <th>{t('sheet.item')}</th>
            <th className="w-12 sm:w-20">{t('sheet.qty')}</th>
            <th className="w-14 sm:w-24">{t('sheet.itemWeight')}</th>
            {!readOnly && <th className={`${canGive ? 'w-16' : 'w-8'} print:hidden`} />}
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={it.rid ?? i}>
              <td>
                <ItemNameField listKey={listKey} index={i} item={it} listId={listId} onOpen={setOpenRef} onDrink={drink(it)} />
              </td>
              <td>
                <NF path={[listKey, i, 'qty']} min={0} step={1} />
              </td>
              <td>
                <NF path={[listKey, i, 'weight']} min={0} step={0.01} />
              </td>
              {!readOnly && (
                <td className="whitespace-nowrap print:hidden">
                  {canGive && it.name.trim() && (
                    <button type="button" className="btn-icon h-8 w-8" onClick={() => setGivingId(it.rid ?? null)} aria-label={`${t('give.button')}: ${it.name}`} title={t('give.button')}>
                      <Gift className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-icon h-8 w-8 text-red-700 dark:text-red-400"
                    onClick={() => set([listKey], items.filter((_, j) => j !== i))}
                    aria-label={`${t('sheet.remove')}: ${it.name}`}
                    title={t('sheet.remove')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2} className="text-right text-xs text-parchment-700 dark:text-parchment-400">
              {t('sheet.subtotal')}
            </td>
            <td className="text-center font-semibold tabular-nums">{itemsWeight(items).toLocaleString(i18n.language)}</td>
            {!readOnly && <td className="print:hidden" />}
          </tr>
        </tfoot>
      </table>
      {!readOnly && (
        <button type="button" className="btn-ghost mt-1 !px-2 !py-1 text-xs print:hidden" onClick={() => set([listKey], [...items, { name: '', qty: 1, weight: 0, ref: null }])}>
          <Plus className="h-4 w-4" />
          {t('sheet.addItem')}
        </button>
      )}
    </div>
  );
}

/** Schaden/Heilung als Text, z. B. „1W8 Hieb“ bzw. „2W4 + 2 Heilung“ */
export function useFormatDamage() {
  const { t, i18n } = useTranslation();
  return (d: { dice: string; type: DamageType }) => `${formatDice(d.dice, asLocale(i18n.language), t)} ${t(`damageType.${d.type}`)}`;
}

/**
 * Name im Inventar mit Vorschlägen aus der Gegenstands-Datenbank. Wird ein Eintrag gewählt, werden Name, Schaden/RK
 * und Beschreibung als Text übernommen, das Gewicht ins Gewichtsfeld geschrieben und die Karte verknüpft.
 */
function ItemNameField({ listKey, index, item, listId, onOpen, onDrink }: { listKey: 'inventory' | 'extraEquipment'; index: number; item: SheetItem; listId: string; onOpen: (id: string) => void; /** Heiltrank */ onDrink?: () => void }) {
  const { t, i18n } = useTranslation();
  /** Katalogeintrag zu einem Namen (deutsch oder englisch) */
  const byName = (name: string) => {
    const n = name.trim().toLocaleLowerCase('de');
    return catalog.find((c) => c.name.toLocaleLowerCase('de') === n || (c.nameEn && c.nameEn.toLocaleLowerCase('de') === n));
  };
  const { sheet, set, readOnly, catalog } = useSheet();
  const formatDamage = useFormatDamage();
  const linked = item.ref ? catalog.find((c) => c.id === item.ref) : null;
  // Name entspricht genau einem Eintrag, ist aber noch nicht verknüpft -> „Übernehmen“ anbieten
  const exact = !linked && item.name.trim() ? byName(item.name) : undefined;

  const update = (patch: Partial<SheetItem>) => set([listKey], sheet[listKey].map((x, i) => (i === index ? { ...x, ...patch } : x)));
  const apply = (c: CatalogItemDto) =>
    update({
      name: catalogInventoryText({ ...c, name: localized(c.name, c.nameEn, i18n.language), description: localized(c.description, c.descriptionEn, i18n.language) }, formatDamage, { ac: t('combat.acShort'), strength: t('catalog.strengthShort') }),
      weight: c.weight,
      ref: c.id,
      letterId: undefined,
      magicItemId: undefined,
      keyId: undefined,
    });

  return (
    // am Handy steht „Trinken“ unter dem Namen, damit er lesbar bleibt
    <div className={`flex items-center gap-1 ${onDrink ? 'flex-wrap sm:flex-nowrap' : ''}`}>
      <input
        className="sheet-input"
        value={item.name}
        list={readOnly ? undefined : listId}
        maxLength={150}
        disabled={readOnly}
        aria-label={t('sheet.item')}
        title={item.name || (readOnly ? undefined : t('catalog.suggestions'))}
        onChange={(e) => {
          const value = e.target.value;
          // Exakter Treffer aus der Vorschlagsliste -> übernehmen
          const match = byName(value);
          if (match && !item.letterId && !item.keyId && value.length > item.name.length + 1) apply(match);
          else update({ name: value, ref: value.trim() ? item.ref : null });
        }}
      />
      {onDrink && <DrinkButton name={item.name.split(' · ')[0].trim()} onClick={onDrink} />}
      {item.letterId && <OpenLetterButton id={item.letterId} name={item.name} />}
      {item.keyId && <KeyRound className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" role="img" aria-label={t('locks.key')} />}
      {exact && !item.letterId && !item.keyId && !readOnly && (
        <button type="button" className="btn-secondary shrink-0 !px-2 !py-0.5 text-xs print:hidden" onClick={() => apply(exact)} title={t('catalog.suggestions')}>
          {t('catalog.take')}
        </button>
      )}
      {linked && (
        <button type="button" className="btn-icon h-7 w-7 shrink-0 print:hidden" onClick={() => onOpen(linked.id)} title={t('catalog.openCard')} aria-label={`${t('catalog.openCard')}: ${linked.name}`}>
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** Gegenstand an einen anderen Charakter der Geschichte übergeben (mit Bestätigung; erscheint im Verlauf der Gruppenkasse) */
function GiveItemDialog({ characterId, index, item, onClose, onDone }: { characterId: string; index: number; item: SheetItem; onClose: () => void; onDone: (inventory: SheetItem[]) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [targets, setTargets] = useState<{ id: string; name: string; player: string }[] | null>(null);
  const [to, setTo] = useState('');
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const max = Math.max(1, item.qty || 1);
  useEffect(() => {
    void api.giveTargets(characterId).then((r) => (setTargets(r.targets), setTo(r.targets[0]?.id ?? '')), () => setTargets([]));
  }, [characterId]);
  const target = targets?.find((x) => x.id === to);
  return (
    <Modal open onClose={onClose} title={t('give.title', { item: item.name })} size="max-w-md">
      {!targets ? (
        <Spinner className="mx-auto h-6 w-6" />
      ) : targets.length === 0 ? (
        <p className="text-sm italic">{t('give.noTargets')}</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!target || !window.confirm(t('give.confirm', { qty, item: item.name, to: target.name }))) return;
            setBusy(true);
            try {
              const r = await api.giveItem(characterId, { index, name: item.name.trim(), qty, toCharacterId: to, note: note.trim() || undefined });
              toast.success(t('give.done', { qty: r.given.qty, item: r.given.item, to: r.given.to }));
              onDone(r.character.data.inventory);
            } catch (err) {
              toast.error(errorMessage(t, err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="block">
            <span className="label">{t('give.to')}</span>
            <select className="input" value={to} onChange={(e) => setTo(e.target.value)}>
              {targets.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.player})
                </option>
              ))}
            </select>
          </label>
          {max > 1 && (
            <label className="block">
              <span className="label">{t('give.qty', { max })}</span>
              <input className="input !w-28 text-center" type="number" min={1} max={max} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(max, Number(e.target.value) || 1)))} />
            </label>
          )}
          <label className="block">
            <span className="label">{t('give.note')}</span>
            <input className="input" value={note} maxLength={200} placeholder={t('give.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
          </label>
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('give.hint')}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !to}>
              {busy ? <Spinner className="h-4 w-4" /> : <Gift className="h-4 w-4" />}
              {t('give.submit')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
