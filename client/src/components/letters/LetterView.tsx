import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Hand, Mail, StickyNote } from 'lucide-react';
import type { LetterDto, LetterKind, MapLetterViewDto } from '@zauberbuch/shared';
import { api, ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent, useLiveEventRaw } from '../../hooks/useLiveEvents';
import { Markdown } from '../Markdown';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

export const LetterIcon = ({ kind, className = 'h-4 w-4' }: { kind: LetterKind; className?: string }) => (kind === 'note' ? <StickyNote className={className} aria-hidden="true" /> : <Mail className={className} aria-hidden="true" />);

/** Der Brief selbst: helles Papier, auch im dunklen Farbschema */
export function LetterPaper({ letter }: { letter: LetterDto }) {
  const { t } = useTranslation();
  const note = letter.kind === 'note';
  return (
    <article className={`letter-paper mx-auto w-full break-words text-ink shadow-[2px_4px_12px_rgba(0,0,0,0.35)] ${note ? 'max-w-md rounded-sm bg-[#f8e9a8] p-5' : 'rounded bg-[#f6ecd2] p-6 sm:p-10'}`} data-testid="letter-paper">
      {letter.imageUrl && <img src={letter.imageUrl} alt={letter.body.trim() ? '' : letter.title} className="mx-auto mb-4 max-h-[60vh] rounded-sm" />}
      {letter.body.trim() && <Markdown className={`[&_p]:whitespace-pre-line ${note ? 'text-base' : 'font-serif text-lg'}`}>{letter.body}</Markdown>}
      {letter.sender && <p className={`mt-6 text-right italic ${note ? 'text-base' : 'font-serif text-lg'}`} aria-label={`${t('letters.sender')}: ${letter.sender}`}>{letter.sender}</p>}
    </article>
  );
}

const Title = ({ letter }: { letter: LetterDto }) => (
  <span className="flex items-center gap-2">
    <LetterIcon kind={letter.kind} className="h-5 w-5 shrink-0" />
    <span className="min-w-0 break-words">{letter.title}</span>
  </span>
);

export function LetterReader({ letter, from = '', onClose }: { letter: LetterDto; /** wer ihn gerade überbracht hat */ from?: string; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal open onClose={onClose} title={<Title letter={letter} />}>
      <div className="space-y-4" data-testid="letter-reader">
        {from && <p className="italic">{t(`letters.broughtBy.${letter.kind}`, { name: from })}</p>}
        <LetterPaper letter={letter} />
        <div className="flex justify-end">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

const SHOW = 'zb-letter';
/** Brief aus Inventar oder Gruppenkasse öffnen (auf jeder Seite, siehe LetterPresenter) */
export const showLetter = (id: string) => window.dispatchEvent(new CustomEvent(SHOW, { detail: id }));

/** Knopf an einem Gegenstand, der ein Brief ist */
export function OpenLetterButton({ id, name, className = 'btn-icon h-7 w-7 shrink-0' }: { id: string; name: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <button type="button" className={`${className} text-amber-800 print:hidden dark:text-amber-300`} onClick={() => showLetter(id)} title={t('letters.read')} aria-label={`${t('letters.read')}: ${name}`}>
      <Mail className="h-4 w-4" />
    </button>
  );
}

/** Zeigt Briefe aus dem Inventar und solche, die der DM gerade übergibt; mehrere nacheinander */
export function LetterPresenter() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();
  const [stack, setStack] = useState<{ letter: LetterDto; from: string }[]>([]);
  const [params, setParams] = useSearchParams();
  const linked = params.get('letter');
  const load = useCallback(
    (id: string, from = '', quiet = false) =>
      void api.letter(id).then(
        ({ letter }) => setStack((s) => [...s.filter((x) => x.letter.id !== letter.id), { letter, from }]),
        (err) => quiet || toast.error(err instanceof ApiError && err.status === 404 ? t('letters.gone') : errorMessage(t, err)),
      ),
    [t, toast],
  );
  useEffect(() => {
    const on = (e: Event) => load((e as CustomEvent<string>).detail);
    window.addEventListener(SHOW, on);
    return () => window.removeEventListener(SHOW, on);
  }, [load]);
  useEffect(() => {
    if (!linked || !user) return;
    load(linked);
    const next = new URLSearchParams(params);
    next.delete('letter');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked, user]);
  useLiveEventRaw((e) => {
    if (e.type === 'letter_given' && user) load(e.letterId, e.from, true);
  });
  const top = stack[0];
  return top ? <LetterReader key={top.letter.id} letter={top.letter} from={top.from} onClose={() => setStack((s) => s.slice(1))} /> : null;
}

/** Spieler: Brief, der auf der Karte liegt oder am Brett hängt, lesen und mitnehmen */
export function MapLetterDialog({ mapId, markId, onClose }: { mapId: string; markId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [view, setView] = useState<MapLetterViewDto | null>(null);
  const [who, setWho] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      void api.mapLetter(mapId, markId).then(setView, (err) => {
        // zu weit weg oder schon von jemand anderem mitgenommen; ein Verbindungsfehler schließt das Fenster nicht
        if (err instanceof ApiError && err.status !== 403 && err.status !== 404) return void toast.error(errorMessage(t, err));
        if (!(err instanceof ApiError)) return;
        toast.error(err.status === 404 ? t('letters.gone') : errorMessage(t, err));
        onClose();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapId, markId],
  );
  useEffect(load, [load]);
  // beim eigenen Mitnehmen meldet der Server die geänderte Karte, bevor die Antwort da ist
  useLiveEvent((e) => e.type === 'maps' && !busy, load);
  if (!view) return null;
  const { letter, characters } = view;
  const free = characters.filter((c) => !c.has);
  const target = free.find((c) => c.id === who) ?? free[0];
  const take = async () => {
    setBusy(true);
    try {
      await api.takeMapLetter(mapId, markId, target.id);
      toast.success(t('letters.taken', { title: letter.title, name: target.name }));
      onClose();
    } catch (err) {
      toast.error(errorMessage(t, err));
      load();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={<Title letter={letter} />}>
      <div className="space-y-4" data-testid="map-letter">
        <LetterPaper letter={letter} />
        {free.length === 0 && characters.length > 0 && <p className="text-sm italic">{t('letters.haveAlready', { names: characters.map((c) => c.name).join(', ') })}</p>}
        {view.stays && target && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('letters.staysHint')}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {free.length > 1 && (
            <label className="mr-auto flex items-center gap-2 text-sm">
              <span className="font-semibold">{t('letters.for')}</span>
              <select className="input !w-auto" value={target.id} onChange={(e) => setWho(e.target.value)}>
                {free.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t(target ? 'letters.leave' : 'common.close')}
          </button>
          {target && (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void take()}>
              {busy ? <Spinner className="h-4 w-4" /> : <Hand className="h-4 w-4" />}
              {t(view.stays ? 'letters.copy' : 'letters.take')}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
