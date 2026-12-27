import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDownToLine, ArrowUpFromLine, Coins as CoinsIcon, Divide, History, KeyRound, Package, PackagePlus, Pencil, Trash2 } from 'lucide-react';
import { COIN_KEYS, coinsInGold, localized, splitCoins, type CoinKey, type Coins, type PartyItemDto, type PartyLogDto, type PartyStateDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { RevealItem } from '../RevealItem';
import { OpenLetterButton } from '../letters/LetterView';
import { ConfirmDialog } from '../ConfirmDialog';
import { Alert, PageSpinner, Spinner } from '../ui';

const emptyCoins = (): Record<CoinKey, string> => ({ pp: '', gp: '', ep: '', sp: '', cp: '' });

/**
 * Infotafel → Gruppenkasse: Münzen und gemeinsames Inventar der Geschichte. Einzahlen und Entnehmen (auch aus dem
 * bzw. in den eigenen Charakterbogen), gleichmäßig aufteilen, Verlauf. Aktualisiert sich live.
 */
export function PartyPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [st, setSt] = useState<PartyStateDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.party(storyId).then(setSt, setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'party' && e.storyId === storyId, load);

  const run = async (fn: () => Promise<PartyStateDto>, done?: string) => {
    setBusy(true);
    try {
      setSt(await fn());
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
  const num = (n: number) => n.toLocaleString(i18n.language, { maximumFractionDigits: 2 });

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <CoinsCard st={st} storyId={storyId} editable={editable} busy={busy} run={run} num={num} />
        <LogCard log={st.log} />
      </div>
      <ItemsCard st={st} storyId={storyId} editable={editable} busy={busy} run={run} num={num} reload={load} />
    </div>
  );
}

type Run = (fn: () => Promise<PartyStateDto>, done?: string) => Promise<boolean>;

function CoinsCard({ st, storyId, editable, busy, run, num }: { st: PartyStateDto; storyId: string; editable: boolean; busy: boolean; run: Run; num: (n: number) => string }) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState(emptyCoins());
  const [characterId, setCharacterId] = useState('');
  const [note, setNote] = useState('');
  const [splitOpen, setSplitOpen] = useState(false);
  const delta = (sign: 1 | -1) => Object.fromEntries(COIN_KEYS.map((k) => [k, sign * (Number.parseInt(amount[k], 10) || 0)])) as Coins;
  const empty = COIN_KEYS.every((k) => !(Number.parseInt(amount[k], 10) > 0));
  const char = st.myCharacters.find((c) => c.id === characterId);
  const submit = async (sign: 1 | -1) => {
    const ok = await run(() => api.partyCoins(storyId, { delta: delta(sign), characterId: characterId || null, note: note.trim() }), t(sign === 1 ? 'party.deposited' : 'party.withdrawn'));
    if (ok) {
      setAmount(emptyCoins());
      setNote('');
    }
  };
  return (
    <section className="parchment space-y-4 p-5">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold">
        <CoinsIcon className="h-5 w-5" />
        {t('party.coins')}
      </h2>
      <div className="grid grid-cols-5 gap-2 text-center">
        {COIN_KEYS.map((k) => (
          <div key={k} className="rounded-lg border border-parchment-400/60 py-2 dark:border-night-700">
            <div className="font-display text-2xl font-bold tabular-nums">{num(st.coins[k])}</div>
            <div className="sheet-label">{t(`party.coin.${k}`)}</div>
          </div>
        ))}
      </div>
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('party.totalGold', { value: num(coinsInGold(st.coins)) })}</p>
      {editable && (
        <div className="space-y-3 border-t border-parchment-300/70 pt-3 dark:border-night-700">
          <div className="grid grid-cols-5 gap-2">
            {COIN_KEYS.map((k) => (
              <label key={k} className="text-center text-xs">
                <input className="input !px-1 text-center" inputMode="numeric" value={amount[k]} onChange={(e) => setAmount({ ...amount, [k]: e.target.value.replace(/\D/g, '').slice(0, 8) })} aria-label={t(`party.coin.${k}`)} placeholder="0" />
                {t(`party.coinShort.${k}`)}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[12rem] flex-1">
              <label htmlFor="pc-char" className="label">
                {t('party.withCharacter')}
              </label>
              <select id="pc-char" className="input" value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
                <option value="">{t('party.noCharacter')}</option>
                {st.myCharacters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({COIN_KEYS.filter((k) => c.coins[k]).map((k) => `${c.coins[k]} ${t(`party.coinShort.${k}`)}`).join(', ') || '0'})
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[10rem] flex-1">
              <label htmlFor="pc-note" className="label">
                {t('party.note')}
              </label>
              <input id="pc-note" className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t('party.notePlaceholder')} />
            </div>
          </div>
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{char ? t('party.hintCharacter', { name: char.name }) : t('party.hintLoot')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy || empty} onClick={() => void submit(1)}>
              <ArrowDownToLine className="h-4 w-4" />
              {t('party.deposit')}
            </button>
            <button type="button" className="btn-secondary" disabled={busy || empty} onClick={() => void submit(-1)}>
              <ArrowUpFromLine className="h-4 w-4" />
              {t('party.withdraw')}
            </button>
            <button type="button" className="btn-ghost ml-auto" disabled={busy || st.storyCharacters.length === 0 || COIN_KEYS.every((k) => !st.coins[k])} onClick={() => setSplitOpen(true)}>
              <Divide className="h-4 w-4" />
              {t('party.split')}
            </button>
          </div>
        </div>
      )}
      {splitOpen && <SplitDialog st={st} onClose={() => setSplitOpen(false)} onSplit={async (ids) => (await run(() => api.partySplit(storyId, ids), t('party.splitDone'))) && setSplitOpen(false)} busy={busy} />}
    </section>
  );
}

function SplitDialog({ st, busy, onClose, onSplit }: { st: PartyStateDto; busy: boolean; onClose: () => void; onSplit: (ids: string[]) => void }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState(new Set(st.storyCharacters.map((c) => c.id)));
  const { each, rest } = splitCoins(st.coins, chosen.size);
  const fmt = (c: Coins) => COIN_KEYS.filter((k) => c[k]).map((k) => `${c[k]} ${t(`party.coinShort.${k}`)}`).join(', ') || '–';
  return (
    <Modal open onClose={onClose} title={t('party.split')} size="max-w-md">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {st.storyCharacters.map((c) => (
            <label key={c.id} className="chip-check">
              <input type="checkbox" checked={chosen.has(c.id)} onChange={() => setChosen((s) => (s.has(c.id) ? new Set([...s].filter((x) => x !== c.id)) : new Set([...s, c.id])))} />
              {c.name} <span className="text-xs opacity-70">({c.owner})</span>
            </label>
          ))}
        </div>
        <p className="text-sm">{t('party.splitEach', { coins: fmt(each) })}</p>
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('party.splitRest', { coins: fmt(rest) })}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={busy || chosen.size === 0 || COIN_KEYS.every((k) => !each[k])} onClick={() => onSplit([...chosen])}>
            <Divide className="h-4 w-4" />
            {t('party.splitNow')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ItemsCard({ st, storyId, editable, busy, run, num, reload }: { st: PartyStateDto; storyId: string; editable: boolean; busy: boolean; run: Run; num: (n: number) => string; reload: () => void }) {
  const { t, i18n } = useTranslation();
  const [adding, setAdding] = useState<'loot' | 'deposit' | null>(null);
  const [taking, setTaking] = useState<PartyItemDto | null>(null);
  const [editing, setEditing] = useState<PartyItemDto | null>(null);
  const [deleting, setDeleting] = useState<PartyItemDto | null>(null);
  const weight = st.items.reduce((n, i) => n + i.qty * i.weight, 0);
  return (
    <section className="parchment space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 font-display text-lg font-bold">
          <Package className="h-5 w-5" />
          {t('party.items')}
        </h2>
        {editable && (
          <>
            <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => setAdding('loot')}>
              <PackagePlus className="h-4 w-4" />
              {t('party.addLoot')}
            </button>
            {st.myCharacters.some((c) => c.inventory.length) && (
              <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => setAdding('deposit')}>
                <ArrowDownToLine className="h-4 w-4" />
                {t('party.depositItem')}
              </button>
            )}
          </>
        )}
      </div>
      {st.items.length === 0 ? (
        <p className="italic text-parchment-700 dark:text-parchment-400">{t('party.noItems')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-parchment-700 dark:text-parchment-400">
                <th className="py-1 pr-2">{t('party.item')}</th>
                <th className="py-1 pr-2 text-right">{t('party.qty')}</th>
                <th className="py-1 pr-2 text-right">{t('party.weight')}</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody className="divide-y divide-parchment-300/70 dark:divide-night-700">
              {st.items.map((i) => (
                <tr key={i.id}>
                  <td className="py-1.5 pr-2">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      {i.name}
                      {i.letterId && <OpenLetterButton id={i.letterId} name={i.name} />}
                      {i.isKey && <KeyRound className="h-4 w-4 text-amber-700 dark:text-amber-400" role="img" aria-label={t('locks.key')} />}
                    </span>
                    {i.unknown && (
                      <span className="flex flex-wrap items-center gap-2 text-xs text-parchment-700 dark:text-parchment-400">
                        {t('items.inTruth', { name: localized(i.unknown.name, i.unknown.nameEn, i18n.language) })}
                        {editable && <RevealItem compact item={{ ...i.unknown, id: i.unknown.itemId, unknown: true, unknownName: i.name, unknownNameEn: '' }} storyId={storyId} onDone={reload} />}
                      </span>
                    )}
                    {i.note && <span className="block text-xs text-parchment-700 dark:text-parchment-400">{i.note}</span>}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{i.qty}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{i.weight ? num(i.qty * i.weight) : '–'}</td>
                  <td className="py-1.5">
                    {editable && (
                      <div className="flex justify-end gap-1">
                        {st.myCharacters.length > 0 && (
                          <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => setTaking(i)} aria-label={`${t('party.take')}: ${i.name}`}>
                            <ArrowUpFromLine className="h-3.5 w-3.5" />
                            {t('party.take')}
                          </button>
                        )}
                        <button type="button" className="btn-icon h-7 w-7" onClick={() => setEditing(i)} title={t('common.edit')} aria-label={`${t('common.edit')}: ${i.name}`}>
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" className="btn-icon h-7 w-7 text-red-700 dark:text-red-400" onClick={() => setDeleting(i)} title={t('common.delete')} aria-label={`${t('common.delete')}: ${i.name}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {weight > 0 && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('party.totalWeight', { weight: num(weight) })}</p>}
      {adding === 'loot' && <LootDialog busy={busy} onClose={() => setAdding(null)} onSave={async (v) => (await run(() => api.partyAddItem(storyId, v), t('party.itemAdded'))) && setAdding(null)} />}
      {adding === 'deposit' && <DepositDialog st={st} busy={busy} onClose={() => setAdding(null)} onSave={async (v) => (await run(() => api.partyAddItem(storyId, v), t('party.itemDeposited'))) && setAdding(null)} />}
      {taking && <TakeDialog st={st} item={taking} busy={busy} onClose={() => setTaking(null)} onSave={async (cid, qty) => (await run(() => api.partyTakeItem(taking.id, cid, qty), t('party.itemTaken'))) && setTaking(null)} />}
      {editing && <LootDialog item={editing} busy={busy} onClose={() => setEditing(null)} onSave={async (v) => (await run(() => api.partyUpdateItem(editing.id, v))) && setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        title={t('party.deleteTitle')}
        message={t('party.deleteText', { name: deleting?.name ?? '' })}
        confirmLabel={t('common.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) await run(() => api.partyDeleteItem(deleting.id));
          setDeleting(null);
        }}
      />
    </section>
  );
}

function LootDialog({ item, busy, onClose, onSave }: { item?: PartyItemDto; busy: boolean; onClose: () => void; onSave: (v: { name: string; qty: number; weight: number; note: string }) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(item?.name ?? '');
  const [qty, setQty] = useState(String(item?.qty ?? 1));
  const [weight, setWeight] = useState(item?.weight ? String(item.weight) : '');
  const [note, setNote] = useState(item?.note ?? '');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({ name: name.trim(), qty: Math.max(1, Number.parseInt(qty, 10) || 1), weight: Math.max(0, Number(weight.replace(',', '.')) || 0), note: note.trim() });
  };
  return (
    <Modal open onClose={onClose} title={item ? t('party.editItem') : t('party.addLoot')} size="max-w-md">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label htmlFor="pl-name" className="label">
            {t('party.item')}
          </label>
          <input id="pl-name" className="input" value={name} maxLength={150} required autoFocus onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="pl-qty" className="label">
              {t('party.qty')}
            </label>
            <input id="pl-qty" className="input text-center" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </div>
          <div>
            <label htmlFor="pl-weight" className="label">
              {t('party.weightEach')}
            </label>
            <input id="pl-weight" className="input text-center" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value.replace(/[^\d.,]/g, '').slice(0, 8))} />
          </div>
        </div>
        <div>
          <label htmlFor="pl-note" className="label">
            {t('party.note')}
          </label>
          <input id="pl-note" className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DepositDialog({ st, busy, onClose, onSave }: { st: PartyStateDto; busy: boolean; onClose: () => void; onSave: (v: { characterId: string; index: number; qty: number }) => void }) {
  const { t } = useTranslation();
  const chars = st.myCharacters.filter((c) => c.inventory.length);
  const [cid, setCid] = useState(chars[0]?.id ?? '');
  const [index, setIndex] = useState(0);
  const [qty, setQty] = useState('1');
  const inv = chars.find((c) => c.id === cid)?.inventory ?? [];
  const item = inv[index];
  return (
    <Modal open onClose={onClose} title={t('party.depositItem')} size="max-w-md">
      <div className="space-y-3">
        <select className="input" value={cid} onChange={(e) => (setCid(e.target.value), setIndex(0))} aria-label={t('party.character')}>
          {chars.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select className="input" value={index} onChange={(e) => (setIndex(Number(e.target.value)), setQty('1'))} aria-label={t('party.item')}>
          {inv.map((i, k) =>
            i.name.trim() ? (
              <option key={k} value={k}>
                {i.name} ({i.qty})
              </option>
            ) : null,
          )}
        </select>
        <label className="block text-sm">
          {t('party.qty')}
          <input className="input !w-24 text-center" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={busy || !item} onClick={() => onSave({ characterId: cid, index, qty: Math.max(1, Math.min(item?.qty || 1, Number.parseInt(qty, 10) || 1)) })}>
            <ArrowDownToLine className="h-4 w-4" />
            {t('party.deposit')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function TakeDialog({ st, item, busy, onClose, onSave }: { st: PartyStateDto; item: PartyItemDto; busy: boolean; onClose: () => void; onSave: (characterId: string, qty: number) => void }) {
  const { t } = useTranslation();
  const [cid, setCid] = useState(st.myCharacters[0]?.id ?? '');
  const [qty, setQty] = useState(String(item.qty));
  return (
    <Modal open onClose={onClose} title={t('party.takeTitle', { name: item.name })} size="max-w-md">
      <div className="space-y-3">
        <select className="input" value={cid} onChange={(e) => setCid(e.target.value)} aria-label={t('party.character')}>
          {st.myCharacters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label className="block text-sm">
          {t('party.qtyOf', { max: item.qty })}
          <input className="input !w-24 text-center" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={busy || !cid} onClick={() => onSave(cid, Math.max(1, Math.min(item.qty, Number.parseInt(qty, 10) || 1)))}>
            <ArrowUpFromLine className="h-4 w-4" />
            {t('party.take')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function LogCard({ log }: { log: PartyLogDto[] }) {
  const { t, i18n } = useTranslation();
  const coins = (c?: Partial<Coins>) =>
    COIN_KEYS.filter((k) => c?.[k])
      .map((k) => `${Math.abs(c![k]!)} ${t(`party.coinShort.${k}`)}`)
      .join(', ');
  const text = (l: PartyLogDto) => {
    const d = l.data;
    if (l.action === 'coins') {
      const sign = Object.values(d.coins ?? {}).some((v) => (v ?? 0) > 0) ? 'in' : 'out';
      return t(`party.log.coins_${sign}${d.character ? '_char' : ''}`, { coins: coins(d.coins), character: d.character });
    }
    if (l.action === 'split') return t('party.log.split', { coins: coins(d.coins), characters: (d.characters ?? []).join(', ') });
    return t(`party.log.${l.action}`, { item: d.item, qty: d.qty ?? '', character: d.character, to: d.to, coins: coins(d.coins) });
  };
  return (
    <section className="parchment space-y-2 p-5">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold">
        <History className="h-5 w-5" />
        {t('party.history')}
      </h2>
      {log.length === 0 ? (
        <p className="italic text-parchment-700 dark:text-parchment-400">{t('party.noHistory')}</p>
      ) : (
        <ul className="max-h-96 space-y-1.5 overflow-y-auto text-sm">
          {log.map((l) => (
            <li key={l.id} className="flex flex-wrap gap-x-2">
              <span className="text-xs tabular-nums text-parchment-700 dark:text-parchment-400">{new Date(l.createdAt).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' })}</span>
              <span>
                <strong>{l.user ?? '—'}</strong> {text(l)}
                {l.data.note && <span className="italic text-parchment-700 dark:text-parchment-400"> – {l.data.note}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
