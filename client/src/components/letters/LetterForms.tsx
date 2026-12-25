import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ImagePlus, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { LETTER_KINDS, type LetterAdminDto, type LetterKind, type MapLetter } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { MarkdownEditor } from '../MarkdownEditor';
import { Modal } from '../Modal';
import { Alert, Spinner } from '../ui';
import { resizeImage } from '../sheet/ImageField';
import { LetterIcon, LetterPaper } from './LetterView';

export type LettersState = { letters: LetterAdminDto[]; characters: { id: string; name: string }[] };

/** Briefe einer Geschichte für den DM, null = noch nicht geladen */
export function useLetters(storyId: string | undefined, enabled = true) {
  const [data, setData] = useState<LettersState | null>(null);
  const [error, setError] = useState<unknown>(null);
  const reload = useCallback(() => {
    if (storyId && enabled) api.letters(storyId).then((r) => (setData(r), setError(null)), setError);
  }, [storyId, enabled]);
  useEffect(reload, [reload]);
  // „maps“: welche Karten einen Brief zeigen
  useLiveEvent((e) => (e.type === 'letters' || e.type === 'maps') && e.storyId === storyId, reload);
  return { data, error, reload };
}

/** NSC-Namen der Geschichte als Vorschläge; Freitext bleibt möglich */
function NpcNames({ id, storyId }: { id: string; storyId: string }) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let on = true;
    api.npcs(storyId).then((r) => on && setNames([...new Set(r.npcs.map((n) => n.name))]), () => undefined);
    return () => void (on = false);
  }, [storyId]);
  return (
    <datalist id={id}>
      {names.map((n) => (
        <option key={n} value={n} />
      ))}
    </datalist>
  );
}

export function LetterForm({ storyId, letter, submitLabel, onDone, onCancel }: { storyId: string; letter: LetterAdminDto | null; submitLabel?: string; onDone: (l: LetterAdminDto) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState(() => ({ title: letter?.title ?? '', body: letter?.body ?? '', imageUrl: letter?.imageUrl ?? null, kind: letter?.kind ?? ('letter' as LetterKind), sender: letter?.sender ?? '', stays: letter?.stays ?? false, note: letter?.note ?? '' }));
  const [busy, setBusy] = useState(false);
  const edit = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const onImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const { url } = await api.uploadDmNoteImage(storyId, await resizeImage(file, 2000));
      edit({ imageUrl: url });
    } catch (err) {
      toast.error(err instanceof Error && err.message === 'too_large' ? t('sheet.imageError') : errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const ready = !!v.title.trim() && (!!v.body.trim() || !!v.imageUrl);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try {
      onDone((letter ? await api.updateLetter(letter.id, v) : await api.createLetter(storyId, v)).letter);
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
    }
  };
  return (
    <form className="space-y-4" onSubmit={submit} data-testid="letter-form">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('letters.kind')}>
        {LETTER_KINDS.map((k) => (
          <label key={k} className="chip-check">
            <input type="radio" name="letter-kind" checked={v.kind === k} onChange={() => edit({ kind: k })} />
            <LetterIcon kind={k} />
            {t(`letters.kinds.${k}`)}
          </label>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">{t('letters.title')}</span>
          <input className="input" value={v.title} maxLength={120} required autoFocus placeholder={t('letters.titlePlaceholder')} onChange={(e) => edit({ title: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">{t('letters.sender')}</span>
          <input className="input" list="letter-npcs" value={v.sender} maxLength={120} placeholder={t('letters.senderPlaceholder')} onChange={(e) => edit({ sender: e.target.value })} />
        </label>
        <NpcNames id="letter-npcs" storyId={storyId} />
      </div>
      <div>
        <label htmlFor="letter-body" className="label">
          {t('letters.body')}
        </label>
        <MarkdownEditor id="letter-body" value={v.body} onChange={(body) => edit({ body })} rows={8} />
      </div>
      <div>
        {v.imageUrl ? (
          <div className="relative inline-block">
            <img src={v.imageUrl} alt="" className="max-h-48 rounded-lg border border-parchment-400/60 dark:border-night-700" />
            <button type="button" className="btn-icon absolute right-1 top-1 bg-white/80 dark:bg-night-900/80" onClick={() => edit({ imageUrl: null })} aria-label={t('handouts.removeImage')} title={t('handouts.removeImage')}>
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
      <label className="chip-check chip-check-block">
        <input type="checkbox" checked={v.stays} onChange={(e) => edit({ stays: e.target.checked })} />
        <span>
          <span className="font-semibold">{t('letters.stays')}</span>
          <span className="block text-xs opacity-80">{t('letters.staysText')}</span>
        </span>
      </label>
      <label className="block">
        <span className="label">{t('letters.note')}</span>
        <input className="input" value={v.note} maxLength={1000} placeholder={t('letters.notePlaceholder')} onChange={(e) => edit({ note: e.target.value })} />
      </label>
      {letter && (letter.maps.length > 0 || letter.holders.length > 0) && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('letters.editHint')}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn-primary" disabled={busy || !ready}>
          {busy && <Spinner className="h-4 w-4" />}
          {submitLabel ?? t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** Übergeben: der Brief landet im Inventar und öffnet sich beim Spieler */
export function GiveLetterDialog({ storyId, letter, characters, onDone, onClose }: { storyId: string; letter: LetterAdminDto; characters: { id: string; name: string }[]; onDone: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [from, setFrom] = useState(letter.sender);
  const [busy, setBusy] = useState(false);
  const has = new Set(letter.holders.map((h) => h.id));
  const give = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.giveLetter(letter.id, [...chosen], from.trim());
      toast.success(t('letters.given', { title: letter.title, names: characters.filter((c) => chosen.has(c.id)).map((c) => c.name).join(', ') }));
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(t, err));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('letters.giveTitle', { title: letter.title })} size="max-w-lg">
      {characters.length === 0 ? (
        <p className="italic">{t('letters.noCharacters')}</p>
      ) : (
        <form className="space-y-4" onSubmit={give} data-testid="letter-give">
          <fieldset>
            <legend className="label">{t('letters.giveTo')}</legend>
            <div className="flex flex-wrap gap-2">
              {characters.map((c) => (
                <label key={c.id} className="chip-check">
                  <input type="checkbox" checked={chosen.has(c.id)} onChange={(e) => setChosen((s) => new Set(e.target.checked ? [...s, c.id] : [...s].filter((x) => x !== c.id)))} />
                  {c.name}
                  {has.has(c.id) && <span className="text-xs opacity-80">({t('letters.hasIt')})</span>}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block">
            <span className="label">{t('letters.from')}</span>
            <input className="input" list="letter-give-npcs" value={from} maxLength={120} placeholder={t('letters.fromPlaceholder')} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <NpcNames id="letter-give-npcs" storyId={storyId} />
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('letters.giveHint')}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary" disabled={busy || chosen.size === 0}>
              {busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              {t('letters.give')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Stelle auf der Karte: vorhandenen Brief hinlegen oder gleich einen neuen schreiben; liegt schon einer da, ansehen und bearbeiten */
export function PlaceLetterDialog({ storyId, mark, onSave, onRemove, onClose }: { storyId: string; mark: MapLetter; onSave: (letterId: string) => void; onRemove: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const { data, error, reload } = useLetters(storyId);
  const [mode, setMode] = useState<'show' | 'pick' | 'new' | 'edit'>(mark.letterId ? 'show' : 'pick');
  const current = data?.letters.find((l) => l.id === mark.letterId) ?? null;
  const empty = data?.letters.length === 0;
  const view = mode === 'pick' && empty ? 'new' : mode === 'show' && data && !current ? (empty ? 'new' : 'pick') : mode;
  const back = () => (current ? setMode('show') : empty ? onClose() : setMode('pick'));
  return (
    <Modal open onClose={onClose} title={view === 'show' && current ? current.title : t(view === 'new' ? 'letters.new' : view === 'edit' ? 'letters.edit' : 'letters.place')}>
      <div className="space-y-4" data-testid="letter-place">
        {error && !data ? (
          <Alert>{errorMessage(t, error)}</Alert>
        ) : !data ? (
          <Spinner className="mx-auto h-6 w-6" />
        ) : view === 'new' ? (
          <LetterForm storyId={storyId} letter={null} submitLabel={t('letters.saveAndPlace')} onDone={(l) => onSave(l.id)} onCancel={back} />
        ) : view === 'edit' && current ? (
          <LetterForm storyId={storyId} letter={current} onDone={() => (reload(), setMode('show'))} onCancel={back} />
        ) : view === 'show' && current ? (
          <>
            <LetterPaper letter={current} />
            <p className="text-xs text-parchment-700 dark:text-parchment-400">{t(current.stays ? 'letters.staysHere' : 'letters.vanishes')}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost mr-auto text-red-700 dark:text-red-400" onClick={onRemove}>
                <Trash2 className="h-4 w-4" />
                {t('letters.remove')}
              </button>
              <button type="button" className="btn-ghost" onClick={() => setMode('pick')}>
                {t('letters.other')}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setMode('edit')}>
                <Pencil className="h-4 w-4" />
                {t('common.edit')}
              </button>
              <button type="button" className="btn-primary" onClick={onClose}>
                {t('common.close')}
              </button>
            </div>
          </>
        ) : (
          <>
            <button type="button" className="btn-primary" onClick={() => setMode('new')}>
              <Plus className="h-4 w-4" />
              {t('letters.new')}
            </button>
            <ul className="max-h-[50vh] divide-y divide-parchment-400/40 overflow-y-auto dark:divide-night-700" aria-label={t('letters.pick')}>
              {data.letters.map((l) => (
                <li key={l.id}>
                  <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded px-2 py-2 text-left hover:bg-parchment-200/70 dark:hover:bg-night-700" onClick={() => onSave(l.id)}>
                    <LetterIcon kind={l.kind} className="h-5 w-5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold">{l.title}</span>
                      <LetterWhere letter={l} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {mark.letterId && !current && (
              <button type="button" className="btn-ghost text-red-700 dark:text-red-400" onClick={onRemove}>
                <Trash2 className="h-4 w-4" />
                {t('letters.remove')}
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/** Wo der Brief gerade ist: auf Karten und bei Charakteren */
export function LetterWhere({ letter }: { letter: LetterAdminDto }) {
  const { t } = useTranslation();
  const parts = [letter.maps.length ? t('letters.onMaps', { names: letter.maps.map((m) => m.name).join(', ') }) : '', letter.holders.length ? t('letters.heldBy', { names: letter.holders.map((h) => h.name).join(', ') }) : ''].filter(Boolean);
  return <span className="block text-xs text-parchment-700 dark:text-parchment-400">{parts.join(' · ') || t('letters.nowhere')}</span>;
}
