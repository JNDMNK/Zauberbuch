import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Coins as CoinsIcon, HandCoins, PackagePlus, Pencil, Plus, Search, ShoppingCart, Store, Trash2 } from 'lucide-react';
import { COIN_KEYS, coinsTotalCp, formatPrice, parsePrice, sellPrice, shopPrice, type CatalogItemDto, type Coins, type ShopDto, type ShopItemDto, type ShopsStateDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { ConfirmDialog } from '../ConfirmDialog';
import { Alert, Checkbox, PageSpinner, Spinner } from '../ui';

type Run = <T>(fn: () => Promise<T>, pick: (r: T) => ShopsStateDto, done?: string) => Promise<boolean>;

/**
 * Infotafel → Gruppenkasse → Läden: Der DM richtet Händler mit Waren und Preisen ein und öffnet sie; Spieler kaufen
 * aus der eigenen Börse oder der Gruppenkasse und verkaufen Waren, die der Laden führt, zum Ankaufspreis.
 */
export function ShopsPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [st, setSt] = useState<ShopsStateDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ShopDto | 'new' | null>(null);
  const load = useCallback(() => {
    api.shops(storyId).then(setSt, setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => (e.type === 'shop' || e.type === 'party') && e.storyId === storyId, load);

  const run: Run = async (fn, pick, done) => {
    setBusy(true);
    try {
      setSt(pick(await fn()));
      if (done) toast.success(done);
      return true;
    } catch (err) {
      toast.error(errorMessage(t, err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!st) return <PageSpinner />;
  const editable = st.canEdit && !readOnly;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 font-display text-xl font-bold">
          <Store className="h-5 w-5" />
          {t('shops.title')}
        </h2>
        {st.isDm && editable && (
          <button type="button" className="btn-primary" onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" />
            {t('shops.new')}
          </button>
        )}
      </div>
      {st.shops.length === 0 ? (
        <p className="parchment p-5 italic text-parchment-700 dark:text-parchment-400">{t(st.isDm ? 'shops.emptyDm' : 'shops.empty')}</p>
      ) : (
        st.shops.map((s) => <ShopCard key={s.id} shop={s} st={st} storyId={storyId} editable={editable} busy={busy} run={run} onEdit={() => setEditing(s)} />)
      )}
      {editing && <ShopForm shop={editing === 'new' ? null : editing} storyId={storyId} busy={busy} run={run} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Purse({ coins }: { coins: Coins }) {
  const { t } = useTranslation();
  const list = COIN_KEYS.filter((k) => coins[k]).map((k) => `${coins[k]} ${t(`party.coinShort.${k}`)}`);
  return <>{list.length ? list.join(', ') : '0'}</>;
}

function ShopCard({ shop, st, storyId, editable, busy, run, onEdit }: { shop: ShopDto; st: ShopsStateDto; storyId: string; editable: boolean; busy: boolean; run: Run; onEdit: () => void }) {
  const { t, i18n } = useTranslation();
  const [buying, setBuying] = useState<ShopItemDto | null>(null);
  const [selling, setSelling] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editItem, setEditItem] = useState<ShopItemDto | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const price = (cp: number) => formatPrice(cp, i18n.language);
  const canBuy = editable && (st.myCharacters.length > 0 || st.isDm);
  return (
    <section className="parchment space-y-3 p-5" data-testid="shop-card">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-[1_1_12rem]">
          <h3 className="flex flex-wrap items-center gap-2 font-display text-lg font-bold">
            {shop.name}
            {st.isDm && <span className={`badge ${shop.open ? 'bg-emerald-200 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-100' : 'bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200'}`}>{t(shop.open ? 'shops.open' : 'shops.closed')}</span>}
            {shop.priceFactor !== 100 && <span className="badge bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100">{t('shops.factorBadge', { value: shop.priceFactor })}</span>}
          </h3>
          {shop.description && <p className="mt-1 whitespace-pre-wrap text-sm">{shop.description}</p>}
        </div>
        {st.isDm && editable && (
          <div className="flex flex-wrap gap-1.5">
            <Checkbox label={t('shops.openForPlayers')} checked={shop.open} onChange={(v) => void run(() => api.updateShop(shop.id, { open: v }), (r) => r)} />
            <button type="button" className="btn-ghost !p-1.5" onClick={onEdit} aria-label={t('common.edit')} title={t('common.edit')}>
              <Pencil className="h-4 w-4" />
            </button>
            <button type="button" className="btn-ghost !p-1.5 text-red-700 dark:text-red-400" onClick={() => setConfirmDelete(true)} aria-label={t('common.delete')} title={t('common.delete')}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      {shop.items.length === 0 ? (
        <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('shops.noItems')}</p>
      ) : (
        <ul className="divide-y divide-parchment-300/70 dark:divide-night-700">
          {shop.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 py-1.5" data-testid="shop-item">
              <div className="min-w-0 flex-[1_1_9rem]">
                <span className="font-semibold">{i.name}</span>
                {i.note && <span className="text-sm italic text-parchment-700 dark:text-parchment-400"> – {i.note}</span>}
                <div className="text-xs text-parchment-700 dark:text-parchment-400">
                  {i.stock === null ? t('shops.stockUnlimited') : i.stock === 0 ? <span className="text-red-700 dark:text-red-400">{t('shops.soldOut')}</span> : t('shops.stock', { count: i.stock })}
                  {i.weight > 0 && ` · ${i.weight.toLocaleString(i18n.language)} ${t('shops.weightUnit')}`}
                </div>
              </div>
              <span className="font-display font-bold tabular-nums">{price(i.finalCp)}</span>
              {canBuy && (
                <button type="button" className="btn-secondary !py-1" disabled={busy || i.stock === 0} onClick={() => setBuying(i)}>
                  <ShoppingCart className="h-4 w-4" />
                  {t('shops.buy')}
                </button>
              )}
              {st.isDm && editable && (
                <>
                  <button type="button" className="btn-ghost !p-1.5" onClick={() => setEditItem(i)} aria-label={t('common.edit')} title={t('common.edit')}>
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button type="button" className="btn-ghost !p-1.5 text-red-700 dark:text-red-400" disabled={busy} onClick={() => void run(() => api.deleteShopItem(i.id), (r) => r)} aria-label={t('common.delete')} title={t('common.delete')}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {st.isDm && editable && (
          <button type="button" className="btn-secondary" onClick={() => setAdding(true)}>
            <PackagePlus className="h-4 w-4" />
            {t('shops.addItems')}
          </button>
        )}
        {editable && shop.buyback > 0 && st.myCharacters.length > 0 && (
          <button type="button" className="btn-secondary" onClick={() => setSelling(true)}>
            <HandCoins className="h-4 w-4" />
            {t('shops.sell')}
          </button>
        )}
        {shop.buyback > 0 && <span className="self-center text-xs text-parchment-700 dark:text-parchment-400">{t('shops.buybackHint', { value: shop.buyback })}</span>}
      </div>
      {buying && <BuyDialog item={buying} st={st} busy={busy} run={run} onClose={() => setBuying(null)} />}
      {selling && <SellDialog shop={shop} st={st} busy={busy} run={run} onClose={() => setSelling(false)} />}
      {adding && <AddItemsDialog shop={shop} storyId={storyId} busy={busy} run={run} onClose={() => setAdding(false)} />}
      {editItem && <ItemDialog item={editItem} busy={busy} run={run} onClose={() => setEditItem(null)} />}
      <ConfirmDialog open={confirmDelete} title={t('shops.deleteTitle')} message={t('shops.deleteMessage', { name: shop.name })} busy={busy} onCancel={() => setConfirmDelete(false)} onConfirm={() => void run(() => api.deleteShop(shop.id), (r) => r).then(() => setConfirmDelete(false))} />
    </section>
  );
}

function BuyDialog({ item, st, busy, run, onClose }: { item: ShopItemDto; st: ShopsStateDto; busy: boolean; run: Run; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [characterId, setCharacterId] = useState(st.myCharacters[0]?.id ?? '');
  const [payFrom, setPayFrom] = useState<'character' | 'party'>(st.myCharacters.length ? 'character' : 'party');
  const [qty, setQty] = useState(1);
  const max = item.stock ?? 1000;
  const total = item.finalCp * qty;
  const char = st.myCharacters.find((c) => c.id === characterId);
  const purse = payFrom === 'party' ? st.partyCoins : char?.coins;
  const enough = purse ? coinsTotalCp(purse) >= total : false;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(() => api.buyShopItem(item.id, { characterId: characterId || null, qty, payFrom }), (r) => r.state, t('shops.bought', { qty, item: item.name, price: formatPrice(total, i18n.language) }));
    if (ok) onClose();
  };
  return (
    <Modal open title={t('shops.buyTitle', { item: item.name })} onClose={onClose} size="max-w-md">
      <form className="space-y-3" onSubmit={submit}>
        <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={t('shops.payFrom')}>
          {(['character', 'party'] as const).map((p) => (
            <label key={p} className="chip-check">
              <input type="radio" name="payFrom" checked={payFrom === p} disabled={p === 'character' && !st.myCharacters.length} onChange={() => setPayFrom(p)} />
              {p === 'character' ? <CoinsIcon className="h-4 w-4" /> : <HandCoins className="h-4 w-4" />}
              {t(`shops.payFromOpt.${p}`)}
            </label>
          ))}
        </div>
        <div>
          <label htmlFor="buy-char" className="label">
            {t('shops.receiver')}
          </label>
          <select id="buy-char" className="input" value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
            {payFrom === 'party' && <option value="">{t('shops.partyInventory')}</option>}
            {st.myCharacters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="buy-qty" className="label">
            {t('shops.qty')}
          </label>
          <input id="buy-qty" type="number" min={1} max={max} className="input w-28" value={qty} onChange={(e) => setQty(Math.max(1, Math.min(max, Number.parseInt(e.target.value, 10) || 1)))} />
        </div>
        <p className="text-sm">
          {t('shops.total')}: <strong data-testid="buy-total">{formatPrice(total, i18n.language)}</strong>
          {purse && (
            <span className="block text-xs text-parchment-700 dark:text-parchment-400">
              {t(payFrom === 'party' ? 'shops.partyPurse' : 'shops.purse')}: <Purse coins={purse} />
            </span>
          )}
        </p>
        {purse && !enough && <Alert>{t('shops.notEnough')}</Alert>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !enough || (payFrom === 'character' && !characterId)}>
            {busy ? <Spinner className="h-4 w-4" /> : <ShoppingCart className="h-4 w-4" />}
            {t('shops.buyNow')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SellDialog({ shop, st, busy, run, onClose }: { shop: ShopDto; st: ShopsStateDto; busy: boolean; run: Run; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [characterId, setCharacterId] = useState(st.myCharacters[0]?.id ?? '');
  const char = st.myCharacters.find((c) => c.id === characterId);
  const offers = (char?.inventory ?? []).map((inv, index) => ({ inv, index, each: sellPrice(shop, inv) })).filter((o) => o.each !== null);
  const sell = (index: number, each: number, name: string) =>
    void run(() => api.sellToShop(shop.id, { characterId, index, qty: 1 }), (r) => r.state, t('shops.sold', { item: name, price: formatPrice(each, i18n.language) }));
  return (
    <Modal open title={t('shops.sellTitle', { shop: shop.name })} onClose={onClose} size="max-w-md">
      <div className="space-y-3">
        <select className="input" value={characterId} onChange={(e) => setCharacterId(e.target.value)} aria-label={t('shops.receiver')}>
          {st.myCharacters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {offers.length === 0 ? (
          <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('shops.nothingToSell')}</p>
        ) : (
          <ul className="divide-y divide-parchment-300/70 dark:divide-night-700">
            {offers.map(({ inv, index, each }) => (
              <li key={index} className="flex items-center gap-2 py-1.5">
                <span className="flex-1">
                  {inv.qty > 1 && `${inv.qty}× `}
                  {inv.name}
                </span>
                <span className="tabular-nums">{formatPrice(each!, i18n.language)}</span>
                <button type="button" className="btn-secondary !py-1" disabled={busy} onClick={() => sell(index, each!, inv.name)}>
                  <HandCoins className="h-4 w-4" />
                  {t('shops.sellOne')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('shops.sellHint')}</p>
      </div>
    </Modal>
  );
}

function ShopForm({ shop, storyId, busy, run, onClose }: { shop: ShopDto | null; storyId: string; busy: boolean; run: Run; onClose: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(shop?.name ?? '');
  const [description, setDescription] = useState(shop?.description ?? '');
  const [priceFactor, setPriceFactor] = useState(shop?.priceFactor ?? 100);
  const [buyback, setBuyback] = useState(shop?.buyback ?? 50);
  const [open, setOpen] = useState(shop?.open ?? false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = { name: name.trim(), description, priceFactor, buyback, open };
    const ok = shop ? await run(() => api.updateShop(shop.id, input), (r) => r, t('shops.saved')) : await run(() => api.createShop(storyId, input), (r) => r.state, t('shops.created'));
    if (ok) onClose();
  };
  return (
    <Modal open title={t(shop ? 'shops.editTitle' : 'shops.new')} onClose={onClose} size="max-w-lg">
      <form className="space-y-3" onSubmit={submit}>
        <div>
          <label htmlFor="shop-name" className="label">
            {t('shops.name')}
          </label>
          <input id="shop-name" className="input" value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} placeholder={t('shops.namePlaceholder')} />
        </div>
        <div>
          <label htmlFor="shop-desc" className="label">
            {t('shops.description')}
          </label>
          <textarea id="shop-desc" className="input min-h-[5rem]" value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="shop-factor" className="label">
              {t('shops.priceFactor')}
            </label>
            <input id="shop-factor" type="number" min={10} max={1000} className="input" value={priceFactor} onChange={(e) => setPriceFactor(Math.max(10, Math.min(1000, Number.parseInt(e.target.value, 10) || 100)))} />
          </div>
          <div>
            <label htmlFor="shop-buyback" className="label">
              {t('shops.buyback')}
            </label>
            <input id="shop-buyback" type="number" min={0} max={100} className="input" value={buyback} onChange={(e) => setBuyback(Math.max(0, Math.min(100, Number.parseInt(e.target.value, 10) || 0)))} />
          </div>
        </div>
        <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('shops.factorHint')}</p>
        <Checkbox label={t('shops.openForPlayers')} checked={open} onChange={setOpen} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Preis-Eingabe in GM/SM/KM */
function PriceInput({ cp, onChange, id }: { cp: number; onChange: (cp: number) => void; id: string }) {
  const { t } = useTranslation();
  const parts = { gp: Math.floor(cp / 100), sp: Math.floor((cp % 100) / 10), cp: cp % 10 };
  const set = (k: keyof typeof parts, v: string) => {
    const n = Math.max(0, Number.parseInt(v, 10) || 0);
    const next = { ...parts, [k]: n };
    onChange(next.gp * 100 + next.sp * 10 + next.cp);
  };
  return (
    <div className="flex gap-2" id={id}>
      {(['gp', 'sp', 'cp'] as const).map((k) => (
        <label key={k} className="text-center text-xs">
          <input className="input w-20 text-center" inputMode="numeric" value={parts[k] || ''} placeholder="0" onChange={(e) => set(k, e.target.value)} aria-label={t(`party.coin.${k}`)} />
          {t(`party.coinShort.${k}`)}
        </label>
      ))}
    </div>
  );
}

function ItemDialog({ item, busy, run, onClose }: { item: ShopItemDto; busy: boolean; run: Run; onClose: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(item.name);
  const [priceCp, setPriceCp] = useState(item.priceCp);
  const [stock, setStock] = useState(item.stock === null ? '' : String(item.stock));
  const [note, setNote] = useState(item.note);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(() => api.updateShopItem(item.id, { name: name.trim(), priceCp, stock: stock === '' ? null : Number.parseInt(stock, 10), note }), (r) => r, t('shops.saved'));
    if (ok) onClose();
  };
  return (
    <Modal open title={t('shops.editItem')} onClose={onClose} size="max-w-md">
      <form className="space-y-3" onSubmit={submit}>
        <input className="input" value={name} maxLength={150} required onChange={(e) => setName(e.target.value)} aria-label={t('shops.itemName')} />
        <div>
          <label htmlFor="item-price" className="label">
            {t('shops.basePrice')}
          </label>
          <PriceInput id="item-price" cp={priceCp} onChange={setPriceCp} />
        </div>
        <div>
          <label htmlFor="item-stock" className="label">
            {t('shops.stockLabel')}
          </label>
          <input id="item-stock" className="input w-28" inputMode="numeric" value={stock} placeholder="∞" onChange={(e) => setStock(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </div>
        <input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={t('shops.notePlaceholder')} aria-label={t('party.note')} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Artikel hinzufügen: aus der Gegenstands-Datenbank (Preis übernommen) oder frei eingeben */
function AddItemsDialog({ shop, storyId, busy, run, onClose }: { shop: ShopDto; storyId: string; busy: boolean; run: Run; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [catalog, setCatalog] = useState<CatalogItemDto[] | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [stock, setStock] = useState('');
  const [name, setName] = useState('');
  const [priceCp, setPriceCp] = useState(0);
  useEffect(() => {
    api.catalog(storyId).then((r) => setCatalog(r.items), () => setCatalog([]));
  }, [storyId]);
  const en = i18n.language.startsWith('en');
  const label = (c: CatalogItemDto) => (en && c.nameEn ? c.nameEn : c.name);
  const have = useMemo(() => new Set(shop.items.map((i) => i.ref).filter(Boolean)), [shop.items]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (catalog ?? []).filter((c) => parsePrice(c.value) !== null && !have.has(c.id) && (!needle || label(c).toLowerCase().includes(needle))).slice(0, 80);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, q, have, en]);
  const stockVal = stock === '' ? null : Number.parseInt(stock, 10);
  const addPicked = async () => {
    const items = (catalog ?? []).filter((c) => picked.has(c.id)).map((c) => ({ name: label(c), priceCp: parsePrice(c.value) ?? 0, stock: stockVal, weight: c.weight, ref: c.id }));
    if (await run(() => api.addShopItems(shop.id, items), (r) => r, t('shops.added', { count: items.length }))) onClose();
  };
  const addManual = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => api.addShopItems(shop.id, [{ name: name.trim(), priceCp, stock: stockVal }]), (r) => r, t('shops.added', { count: 1 }))) onClose();
  };
  return (
    <Modal open title={t('shops.addItemsTitle', { shop: shop.name })} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label htmlFor="add-stock" className="label">
            {t('shops.stockLabel')}
          </label>
          <input id="add-stock" className="input w-28" inputMode="numeric" value={stock} placeholder="∞" onChange={(e) => setStock(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </div>
        <section className="space-y-2">
          <h3 className="font-display font-bold">{t('shops.fromCatalog')}</h3>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-parchment-700 dark:text-parchment-400" />
            <input type="search" className="input !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('shops.searchCatalog')} aria-label={t('shops.searchCatalog')} />
          </div>
          {!catalog ? (
            <Spinner />
          ) : (
            <ul className="max-h-64 space-y-0.5 overflow-y-auto rounded border border-parchment-300/70 p-2 dark:border-night-700">
              {list.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={picked.has(c.id)}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        setPicked(next);
                      }}
                    />
                    <span className="flex-1">{label(c)}</span>
                    <span className="tabular-nums text-parchment-700 dark:text-parchment-400">{formatPrice(shopPrice(parsePrice(c.value) ?? 0, shop.priceFactor), i18n.language)}</span>
                  </label>
                </li>
              ))}
              {list.length === 0 && <li className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('shops.noMatches')}</li>}
            </ul>
          )}
          <button type="button" className="btn-primary" disabled={busy || picked.size === 0} onClick={() => void addPicked()}>
            <PackagePlus className="h-4 w-4" />
            {t('shops.addPicked', { count: picked.size })}
          </button>
        </section>
        <form className="space-y-2 border-t border-parchment-300/70 pt-3 dark:border-night-700" onSubmit={addManual}>
          <h3 className="font-display font-bold">{t('shops.manual')}</h3>
          <input className="input" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} placeholder={t('shops.itemName')} aria-label={t('shops.itemName')} />
          <PriceInput id="add-price" cp={priceCp} onChange={setPriceCp} />
          <button type="submit" className="btn-secondary" disabled={busy || !name.trim()}>
            <Plus className="h-4 w-4" />
            {t('shops.addManual')}
          </button>
        </form>
      </div>
    </Modal>
  );
}
