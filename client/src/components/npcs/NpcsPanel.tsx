import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AtSign, Eye, EyeOff, ImagePlus, MapPin, Pencil, Plus, Search, Trash2, UserRound, X } from 'lucide-react';
import { NPC_ATTITUDES, type NpcAttitude, type NpcDto, type NpcInput } from '@zauberbuch/shared';
import { useLinkedEntry } from '../../hooks/useLinkedEntry';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { resizeImage } from '../sheet/ImageField';
import { ConfirmDialog } from '../ConfirmDialog';
import { Markdown } from '../Markdown';
import { Modal } from '../Modal';
import { Alert, PageSpinner, Spinner } from '../ui';
import { withWidth } from '../../lib/imageSize';

const ATT_CLS: Record<NpcAttitude, string> = {
  unknown: 'bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200',
  friendly: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  neutral: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  hostile: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
};

type Filter = 'all' | 'dm' | 'own' | 'hidden';

/** Infotafel → NPCs: freigegebene NPCs des DMs mit Bild, eigene Einträge der Spieler und private Notizen */
export function NpcsPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [npcs, setNpcs] = useState<NpcDto[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<NpcDto | 'new' | null>(null);
  const [confirm, setConfirm] = useState<NpcDto | null>(null);
  const load = useCallback(() => {
    api.npcs(storyId).then((r) => (setNpcs(r.npcs), setCanManage(r.canManage)), setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLinkedEntry('npc', npcs, (n) => setOpenId(n.id));
  useLiveEvent((e) => e.type === 'npcs' && e.storyId === storyId, load);
  const manage = canManage && !readOnly;

  const shown = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    return (npcs ?? []).filter(
      (n) =>
        (filter === 'all' || (filter === 'own' ? n.own : filter === 'dm' ? !n.own : !n.own && !n.revealed)) &&
        (!needle || [n.name, n.role, n.location, n.description, n.myNote].some((x) => x.toLocaleLowerCase().includes(needle))),
    );
  }, [npcs, q, filter]);

  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!npcs) return <PageSpinner />;
  const open = npcs.find((n) => n.id === openId);
  const replace = (n: NpcDto) => setNpcs((l) => (l?.some((x) => x.id === n.id) ? l.map((x) => (x.id === n.id ? n : x)) : [...(l ?? []), n].sort((a, b) => a.name.localeCompare(b.name))));

  return (
    <div className="space-y-4">
      <p className="text-sm text-parchment-700 dark:text-parchment-400">{t(manage ? 'npcs.hintDm' : 'npcs.hint')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-parchment-700 dark:text-parchment-400" />
          <input type="search" className="input !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('npcs.search')} aria-label={t('common.search')} />
        </div>
        <select className="input !w-auto" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label={t('npcs.filter')}>
          <option value="all">{t('npcs.filters.all')}</option>
          <option value="dm">{t('npcs.filters.dm')}</option>
          <option value="own">{t('npcs.filters.own')}</option>
          {manage && <option value="hidden">{t('npcs.filters.hidden')}</option>}
        </select>
        {!readOnly && (
          <button type="button" className="btn-primary" onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" />
            {t(manage ? 'npcs.add' : 'npcs.addOwn')}
          </button>
        )}
      </div>
      {shown.length === 0 ? (
        <div className="parchment px-6 py-10 text-center italic">{t(npcs.length ? 'npcs.noMatch' : manage ? 'npcs.emptyDm' : 'npcs.empty')}</div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => setOpenId(n.id)} className="parchment flex w-full items-start gap-3 p-3 text-left transition hover:-translate-y-0.5 hover:shadow-lg">
                <Portrait npc={n} className="h-20 w-20" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-lg font-bold">{n.name}</span>
                  {n.role && <span className="block truncate text-sm">{n.role}</span>}
                  {n.location && (
                    <span className="flex items-center gap-1 truncate text-xs text-parchment-700 dark:text-parchment-400">
                      <MapPin className="h-3 w-3 shrink-0" />
                      {n.location}
                    </span>
                  )}
                  <span className="mt-1 flex flex-wrap gap-1">
                    {n.attitude !== 'unknown' && <span className={`badge ${ATT_CLS[n.attitude]}`}>{t(`npcs.attitudes.${n.attitude}`)}</span>}
                    {n.own && <span className="badge bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200">{t('npcs.ownBadge')}</span>}
                    {manage && !n.own && !n.revealed && <span className="badge bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">{t('npcs.hiddenBadge')}</span>}
                    {n.myNote && <span className="badge bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200">{t('npcs.noteBadge')}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <NpcDetail
          npc={open}
          storyId={storyId}
          manage={manage}
          readOnly={readOnly}
          onClose={() => setOpenId(null)}
          onEdit={() => setEditing(open)}
          onDelete={() => setConfirm(open)}
          onChange={replace}
        />
      )}
      {editing && (
        <NpcForm
          storyId={storyId}
          npc={editing === 'new' ? null : editing}
          dm={manage}
          onClose={() => setEditing(null)}
          onSaved={(n) => {
            replace(n);
            setEditing(null);
            toast.success(t('npcs.saved'));
          }}
        />
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={t('npcs.deleteTitle')}
        message={t('npcs.deleteText', { name: confirm?.name ?? '' })}
        confirmLabel={t('common.delete')}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await api.deleteNpc(confirm.id);
            setNpcs((l) => l?.filter((x) => x.id !== confirm.id) ?? null);
            setOpenId(null);
          } catch (err) {
            toast.error(errorMessage(t, err));
          }
          setConfirm(null);
        }}
      />
    </div>
  );
}

function Portrait({ npc, className }: { npc: Pick<NpcDto, 'imageUrl' | 'name'>; className: string }) {
  return npc.imageUrl ? (
    <img src={withWidth(npc.imageUrl, 480)} alt="" loading="lazy" className={`${className} shrink-0 rounded-lg object-cover shadow`} />
  ) : (
    <span className={`${className} flex shrink-0 items-center justify-center rounded-lg bg-parchment-300/70 text-parchment-800 dark:bg-night-700 dark:text-parchment-300`} aria-hidden="true">
      <UserRound className="h-1/2 w-1/2" />
    </span>
  );
}

export function NpcDetail({ npc, storyId, manage, readOnly, onClose, onEdit, onDelete, onChange }: { npc: NpcDto; storyId: string; manage: boolean; readOnly: boolean; onClose: () => void; onEdit?: () => void; onDelete?: () => void; onChange: (n: NpcDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [note, setNote] = useState(npc.myNote);
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const saveNote = (body: string) => {
    setNote(body);
    setState('saving');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      api.updateNpcNote(npc.id, body).then(
        () => (setState('saved'), onChange({ ...npc, myNote: body })),
        (err) => (setState('idle'), toast.error(errorMessage(t, err))),
      );
    }, 700);
  };
  const canEdit = !readOnly && (npc.own || manage) && !!onEdit;
  const [mentions, setMentions] = useState<{ kind: 'post' | 'dmnote'; id: string; title: string; date: string }[] | null>(null);
  useEffect(() => {
    api.npcMentions(npc.id).then((r) => setMentions(r.mentions), () => setMentions([]));
  }, [npc.id]);
  const copyRef = () => {
    void navigator.clipboard?.writeText(`@[${npc.name}]`).then(() => toast.success(t('npcs.refCopied', { ref: `@[${npc.name}]` })), () => undefined);
  };
  return (
    <Modal open onClose={onClose} title={npc.name} size="max-w-3xl">
      <div className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row">
          {npc.imageUrl && (
            <a href={npc.imageUrl} target="_blank" rel="noreferrer" className="shrink-0">
              <img src={npc.imageUrl} alt={npc.name} className="max-h-80 w-full rounded-lg object-contain shadow sm:w-64" />
            </a>
          )}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {npc.role && <span className="badge bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">{npc.role}</span>}
              {npc.location && (
                <span className="badge bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">
                  <MapPin className="mr-0.5 inline h-3 w-3" />
                  {npc.location}
                </span>
              )}
              <span className={`badge ${ATT_CLS[npc.attitude]}`}>{t(`npcs.attitudes.${npc.attitude}`)}</span>
              {npc.own && <span className="badge bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200">{t('npcs.ownBadge')}</span>}
            </div>
            {npc.description ? <Markdown className="text-sm">{npc.description}</Markdown> : <p className="text-sm italic">{t('npcs.noDescription')}</p>}
          </div>
        </div>
        <div>
          <label className="label flex items-center gap-2" htmlFor="npc-note">
            {t('npcs.myNote')}
            <span className="text-xs font-normal text-parchment-700 dark:text-parchment-400">
              {state === 'saving' ? t('npcs.saving') : state === 'saved' ? t('npcs.noteSaved') : t('npcs.myNoteHint')}
            </span>
          </label>
          <textarea id="npc-note" className="input min-h-[6rem]" value={note} maxLength={10000} disabled={readOnly} onChange={(e) => saveNote(e.target.value)} placeholder={t('npcs.myNotePlaceholder')} />
        </div>
        <div>
          <p className="label">{t('npcs.mentioned')}</p>
          {mentions === null ? (
            <Spinner className="h-4 w-4" />
          ) : mentions.length === 0 ? (
            <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('npcs.notMentioned', { ref: `@[${npc.name}]` })}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {mentions.map((m) => (
                <li key={m.kind + m.id} className="flex items-center gap-2">
                  <span className="badge bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">{t(`npcs.mentionKinds.${m.kind}`)}</span>
                  <Link className="truncate underline" to={m.kind === 'post' ? `/board/${storyId}?q=${encodeURIComponent(m.title.slice(0, 40))}` : `/board/${storyId}?tab=dm&note=${m.id}`} onClick={onClose}>
                    {m.title || '—'}
                  </Link>
                  <span className="ml-auto shrink-0 text-xs text-parchment-700 dark:text-parchment-400">{new Date(m.date).toLocaleDateString()}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-ghost mr-auto" onClick={copyRef} title={t('npcs.copyRefHint')}>
            <AtSign className="h-4 w-4" />
            {t('npcs.copyRef')}
          </button>
        {canEdit && (
          <div className="flex flex-wrap justify-end gap-2">
            {manage && !npc.own && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void api.updateNpc(npc.id, { revealed: !npc.revealed }).then((r) => (onChange(r.npc), toast.success(t(r.npc.revealed ? 'npcs.revealedToast' : 'npcs.hiddenToast'))), (err) => toast.error(errorMessage(t, err)))}
              >
                {npc.revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                {t(npc.revealed ? 'npcs.hide' : 'npcs.reveal')}
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
              {t('common.edit')}
            </button>
            <button type="button" className="btn-secondary text-red-700 dark:text-red-400" onClick={onDelete}>
              <Trash2 className="h-4 w-4" />
              {t('common.delete')}
            </button>
          </div>
        )}
        </div>
      </div>
    </Modal>
  );
}

function NpcForm({ storyId, npc, dm, onClose, onSaved }: { storyId: string; npc: NpcDto | null; dm: boolean; onClose: () => void; onSaved: (n: NpcDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [f, setF] = useState<Required<Omit<NpcInput, 'imageUrl'>> & { imageUrl: string | null }>({
    name: npc?.name ?? '',
    role: npc?.role ?? '',
    location: npc?.location ?? '',
    attitude: npc?.attitude ?? 'unknown',
    description: npc?.description ?? '',
    imageUrl: npc?.imageUrl ?? null,
    revealed: npc?.revealed ?? false,
  });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const isDmEntry = dm && !npc?.own;
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const { url } = await api.uploadDmNoteImage(storyId, await resizeImage(file, 800));
      setF((x) => ({ ...x, imageUrl: url }));
    } catch (err) {
      toast.error(err instanceof Error && err.message === 'too_large' ? t('sheet.imageError') : errorMessage(t, err));
    } finally {
      setUploading(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={npc ? t('npcs.editTitle', { name: npc.name }) : t(isDmEntry ? 'npcs.add' : 'npcs.addOwn')} size="max-w-2xl">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const input = isDmEntry ? f : { ...f, imageUrl: undefined, revealed: undefined };
            onSaved((npc ? await api.updateNpc(npc.id, input) : await api.createNpc(storyId, input)).npc);
          } catch (err) {
            toast.error(errorMessage(t, err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {!isDmEntry && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('npcs.ownHint')}</p>}
        <div className="flex gap-3">
          {isDmEntry && (
            <div className="flex shrink-0 flex-col items-center gap-1">
              <Portrait npc={{ name: f.name, imageUrl: f.imageUrl }} className="h-24 w-24" />
              <div className="flex gap-1">
                <button type="button" className="btn-icon h-8 w-8" onClick={() => fileRef.current?.click()} aria-label={t('npcs.image')} title={t('npcs.image')} disabled={uploading}>
                  {uploading ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}
                </button>
                {f.imageUrl && (
                  <button type="button" className="btn-icon h-8 w-8" onClick={() => setF({ ...f, imageUrl: null })} aria-label={t('npcs.removeImage')}>
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={upload} aria-label={t('npcs.image')} />
            </div>
          )}
          <div className="grid grid-cols-1 flex-1 gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="label">{t('npcs.name')}</span>
              <input className="input" value={f.name} maxLength={100} required autoFocus onChange={(e) => setF({ ...f, name: e.target.value })} />
            </label>
            <label>
              <span className="label">{t('npcs.role')}</span>
              <input className="input" value={f.role} maxLength={120} onChange={(e) => setF({ ...f, role: e.target.value })} placeholder={t('npcs.rolePlaceholder')} />
            </label>
            <label>
              <span className="label">{t('npcs.location')}</span>
              <input className="input" value={f.location} maxLength={120} onChange={(e) => setF({ ...f, location: e.target.value })} />
            </label>
            <label>
              <span className="label">{t('npcs.attitude')}</span>
              <select className="input" value={f.attitude} onChange={(e) => setF({ ...f, attitude: e.target.value as NpcAttitude })}>
                {NPC_ATTITUDES.map((a) => (
                  <option key={a} value={a}>
                    {t(`npcs.attitudes.${a}`)}
                  </option>
                ))}
              </select>
            </label>
            {isDmEntry && (
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input type="checkbox" checked={f.revealed} onChange={(e) => setF({ ...f, revealed: e.target.checked })} />
                {t('npcs.revealedLabel')}
              </label>
            )}
          </div>
        </div>
        <label className="block">
          <span className="label">{t('npcs.description')}</span>
          <textarea className="input min-h-[8rem]" value={f.description} maxLength={20000} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder={t(isDmEntry ? 'npcs.descriptionDm' : 'npcs.descriptionOwn')} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !f.name.trim()}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
