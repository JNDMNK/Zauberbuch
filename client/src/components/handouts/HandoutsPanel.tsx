import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Eye, ImagePlus, Presentation, Plus, Send, Trash2, X , BookmarkCheck } from 'lucide-react';
import type { ChatContactDto, HandoutDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { resizeImage } from '../sheet/ImageField';
import { MarkdownEditor } from '../MarkdownEditor';
import { ConfirmDialog } from '../ConfirmDialog';
import { Alert, PageSpinner, Spinner } from '../ui';
import { HandoutViewer } from './HandoutViewer';
import { ShowOnDisplayButton } from '../display/DisplayControls';
import { withWidth } from '../../lib/imageSize';

/**
 * Infotafel → Handouts: DMs zeigen Bilder und Texte, die sich bei den Spielern sofort groß öffnen. Alle sehen hier
 * die Handouts, die ihnen gezeigt wurden, und können sie jederzeit wieder öffnen.
 */
export function HandoutsPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState<HandoutDto[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<HandoutDto | null>(null);
  const [confirm, setConfirm] = useState<HandoutDto | null>(null);
  const load = useCallback(() => {
    api.handouts(storyId).then((r) => (setList(r.handouts), setCanManage(r.canManage)), setError);
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => e.type === 'handout' && e.storyId === storyId, load);
  // Link aus einer Benachrichtigung: ?handout=<id> öffnet das Handout
  const linked = params.get('handout');
  useEffect(() => {
    if (!linked || !list) return;
    const h = list.find((x) => x.id === linked);
    if (h) setOpen(h);
    const next = new URLSearchParams(params);
    next.delete('handout');
    setParams(next, { replace: true });
  }, [linked, list, params, setParams]);

  const showAgain = async (h: HandoutDto) => {
    try {
      const r = await api.showHandout(h.id);
      toast.success(t('handouts.shown', { count: r.shownTo }));
      load();
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };

  const [filter, setFilter] = useState<'all' | 'pinned'>('all');
  if (error) return <Alert>{errorMessage(t, error)}</Alert>;
  if (!list) return <PageSpinner />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-[1_1_14rem] text-sm text-parchment-700 dark:text-parchment-400">{t(canManage ? 'handouts.hintDm' : 'handouts.hint')}</p>
        {canManage && !readOnly && !creating && (
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            {t('handouts.new')}
          </button>
        )}
      </div>
      {creating && <HandoutForm storyId={storyId} onDone={(h) => (setCreating(false), h && setList((l) => [h, ...(l ?? [])]))} />}
      {list.length === 0 && !creating && <div className="parchment px-6 py-10 text-center italic">{t(canManage ? 'handouts.emptyDm' : 'handouts.empty')}</div>}
      {list.some((h) => h.pinned) && (
        <div className="flex gap-1.5" role="group" aria-label={t('handouts.filter')}>
          {(['all', 'pinned'] as const).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`rounded-full border px-3 py-1 text-sm ${filter === f ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-400/70 dark:border-night-700'}`}>
              {t(f === 'all' ? 'handouts.filterAll' : 'handouts.filterPinned')}
            </button>
          ))}
        </div>
      )}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {list.filter((h) => filter === 'all' || h.pinned).map((h) => (
          <li key={h.id} className="parchment flex flex-col overflow-hidden">
            <button type="button" className="group block text-left" onClick={() => setOpen(h)} aria-label={`${t('handouts.open')}: ${h.title}`}>
              {h.imageUrl ? (
                <img src={withWidth(h.imageUrl, 480)} alt="" loading="lazy" className="h-44 w-full object-cover transition group-hover:opacity-90" />
              ) : (
                <div className="line-clamp-6 h-44 overflow-hidden whitespace-pre-wrap bg-parchment-100/60 p-4 font-serif text-sm italic dark:bg-night-900/50">{h.body}</div>
              )}
            </button>
            <div className="flex flex-1 flex-col gap-1 p-4">
              <h3 className="flex items-start gap-1.5 font-display text-lg font-bold leading-tight">
                {h.pinned && <BookmarkCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-label={t('handouts.isPinned')} />}
                {h.title}
              </h3>
              <p className="text-xs text-parchment-700 dark:text-parchment-400">
                {new Date(h.shownAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })}
                {' · '}
                {h.recipients.length ? t('handouts.onlyFor', { names: h.recipients.join(', ') }) : t('handouts.forAll')}
              </p>
              <div className="mt-auto flex items-center gap-1 pt-2">
                <button type="button" className="btn-ghost !px-2 !py-1 text-sm" onClick={() => setOpen(h)}>
                  <Eye className="h-4 w-4" />
                  {t('handouts.open')}
                </button>
                {canManage && !readOnly && (
                  <>
                    <button type="button" className="btn-ghost !px-2 !py-1 text-sm" onClick={() => void showAgain(h)} title={t('handouts.showAgainHint')}>
                      <Presentation className="h-4 w-4" />
                      {t('handouts.showAgain')}
                    </button>
                    <ShowOnDisplayButton storyId={storyId} state={{ kind: 'handout', id: h.id }} className="btn-ghost !px-2 !py-1 text-sm" />
                    <button type="button" className="btn-icon ml-auto text-red-700 dark:text-red-400" onClick={() => setConfirm(h)} title={t('common.delete')} aria-label={`${t('common.delete')}: ${h.title}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {open && <HandoutViewer handout={open} onClose={() => setOpen(null)} onChange={(h) => setList((l) => l?.map((x) => (x.id === h.id ? h : x)) ?? null)} />}
      <ConfirmDialog
        open={confirm !== null}
        title={t('handouts.deleteTitle')}
        message={t('handouts.deleteText', { name: confirm?.title ?? '' })}
        confirmLabel={t('common.delete')}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await api.deleteHandout(confirm.id);
            setList((l) => l?.filter((x) => x.id !== confirm.id) ?? null);
          } catch (err) {
            toast.error(errorMessage(t, err));
          }
          setConfirm(null);
        }}
      />
    </div>
  );
}

/** Neues Handout: Titel, Bild, Text, Empfänger (keine Auswahl = alle) – wird sofort gezeigt */
function HandoutForm({ storyId, onDone }: { storyId: string; onDone: (h: HandoutDto | null) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [players, setPlayers] = useState<ChatContactDto[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.chatStory(storyId).then((r) => setPlayers(r.contacts.filter((c) => c.userId !== user?.id)), () => setPlayers([]));
  }, [storyId, user?.id]);

  const onImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      setImageUrl((await api.uploadDmNoteImage(storyId, await resizeImage(file, 2000))).url);
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 120));
    } catch (err) {
      toast.error(err instanceof Error && err.message === 'too_large' ? t('sheet.imageError') : errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || (!imageUrl && !body.trim())) return;
    setBusy(true);
    try {
      const r = await api.createHandout(storyId, { title: title.trim(), body, imageUrl, recipientIds: [...chosen] });
      toast.success(t('handouts.shown', { count: r.shownTo }));
      onDone(r.handout);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="parchment space-y-4 p-5">
      <div>
        <label htmlFor="ho-title" className="label">
          {t('handouts.title')}
        </label>
        <input id="ho-title" className="input" value={title} maxLength={120} required autoFocus onChange={(e) => setTitle(e.target.value)} placeholder={t('handouts.titlePlaceholder')} />
      </div>
      <div>
        <span className="label">{t('handouts.image')}</span>
        {imageUrl ? (
          <div className="relative inline-block">
            <img src={imageUrl} alt="" className="max-h-56 rounded-lg border border-parchment-400/60 dark:border-night-700" />
            <button type="button" className="btn-icon absolute right-1 top-1 bg-white/80 dark:bg-night-900/80" onClick={() => setImageUrl(null)} aria-label={t('handouts.removeImage')} title={t('handouts.removeImage')}>
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}
            {t('handouts.chooseImage')}
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onImage} aria-label={t('handouts.chooseImage')} />
      </div>
      <div>
        <label htmlFor="ho-body" className="label">
          {t('handouts.text')} <span className="font-normal text-parchment-700 dark:text-parchment-400">({t('board.optional')})</span>
        </label>
        <MarkdownEditor id="ho-body" value={body} onChange={setBody} rows={6} />
      </div>
      <div>
        <span className="label">{t('handouts.recipients')}</span>
        <div className="flex flex-wrap gap-2">
          {players === null ? (
            <Spinner />
          ) : players.length === 0 ? (
            <span className="text-sm italic">{t('handouts.noPlayers')}</span>
          ) : (
            players.map((p) => (
              <label key={p.userId} className="chip-check">
                <input type="checkbox" checked={chosen.has(p.userId)} onChange={() => setChosen((s) => (s.has(p.userId) ? new Set([...s].filter((x) => x !== p.userId)) : new Set([...s, p.userId])))} />
                {p.username}
              </label>
            ))
          )}
        </div>
        <p className="mt-1 text-xs text-parchment-700 dark:text-parchment-400">{t('handouts.recipientsHint')}</p>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={() => onDone(null)}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn-primary" disabled={busy || !title.trim() || (!imageUrl && !body.trim())}>
          {busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />}
          {t('handouts.showNow')}
        </button>
      </div>
    </form>
  );
}
