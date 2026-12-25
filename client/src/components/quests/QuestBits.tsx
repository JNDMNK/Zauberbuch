import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Coins, Lock, Pin, UserRound, X } from 'lucide-react';
import type { CalendarDto, QuestBoardDto, QuestDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

/** Annehmen / Ablehnen (mit optionaler Begründung, die nur der DM sieht) */
export function RespondButtons({ quest, onDone, ignoreLabel = false, acceptOnly = false }: { quest: QuestDto; onDone: (q: QuestDto) => void; ignoreLabel?: boolean; /** ohne „Ablehnen“ */ acceptOnly?: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (accept: boolean) => {
    setBusy(true);
    try {
      const r = await api.respondQuest(quest.id, accept, accept ? '' : reason.trim());
      toast.success(t(accept ? 'quests.offer.accepted' : 'quests.offer.declined', { name: quest.title }));
      setDeclining(false);
      onDone(r.quest);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  if (declining)
    return (
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(false);
        }}
      >
        <input className="input !py-1.5 text-sm" value={reason} maxLength={300} autoFocus onChange={(e) => setReason(e.target.value)} placeholder={t('quests.offer.reasonPlaceholder')} aria-label={t('quests.offer.reason')} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => setDeclining(false)}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-secondary !py-1 text-sm" disabled={busy}>
            {busy ? <Spinner className="h-4 w-4" /> : <X className="h-4 w-4" />}
            {t(ignoreLabel ? 'quests.offer.ignore' : 'quests.offer.decline')}
          </button>
        </div>
      </form>
    );
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {!acceptOnly && (
        <button type="button" className="btn-ghost !py-1 text-sm" disabled={busy} onClick={() => setDeclining(true)}>
          <X className="h-4 w-4" />
          {t(ignoreLabel ? 'quests.offer.ignore' : 'quests.offer.decline')}
        </button>
      )}
      <button type="button" className="btn-primary !py-1 text-sm" disabled={busy} onClick={() => void send(true)}>
        {busy ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}
        {t('quests.offer.accept')}
      </button>
    </div>
  );
}

/** Zettel am schwarzen Brett */
export function QuestNote({ quest, rotate, large = false, children }: { quest: Pick<QuestDto, 'id' | 'title' | 'giver' | 'reward' | 'description' | 'participants'>; rotate: number; large?: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <li className="relative rounded-sm bg-[#f6ecd2] p-4 pt-5 text-ink shadow-[2px_4px_10px_rgba(0,0,0,0.35)]" style={{ transform: `rotate(${rotate}deg)` }} data-testid="quest-note">
      <Pin className="absolute left-1/2 top-1 h-4 w-4 -translate-x-1/2 fill-red-700 text-red-900" aria-hidden="true" />
      <h4 className={`font-display font-bold leading-tight ${large ? 'text-3xl' : 'text-lg'}`}>{quest.title}</h4>
      <div className={`mt-1 space-y-0.5 ${large ? 'text-xl' : 'text-sm'}`}>
        {quest.giver && (
          <p className="flex items-center gap-1">
            <UserRound className="h-3.5 w-3.5 shrink-0" />
            {quest.giver}
          </p>
        )}
        {quest.reward && (
          <p className="flex items-center gap-1 font-semibold">
            <Coins className="h-3.5 w-3.5 shrink-0" />
            {quest.reward}
          </p>
        )}
      </div>
      {quest.description && <p className={`mt-2 line-clamp-5 whitespace-pre-wrap italic ${large ? 'text-lg' : 'text-sm'}`}>{quest.description}</p>}
      {quest.participants.length > 0 && <p className={`mt-2 font-semibold text-emerald-800 ${large ? 'text-lg' : 'text-xs'}`}>{t('quests.participants', { names: quest.participants.join(', ') })}</p>}
      {children && <div className="mt-3">{children}</div>}
    </li>
  );
}

/** Korkbrett mit Zetteln */
export function CorkBoard({ board, header, children, large = false }: { board: Pick<QuestBoardDto, 'name' | 'description'>; header?: ReactNode; children: ReactNode; large?: boolean }) {
  return (
    <section
      className="rounded-xl border-[10px] border-[#6b4423] p-4 shadow-inner"
      style={{ backgroundColor: '#b9895a', backgroundImage: 'radial-gradient(rgba(0,0,0,0.12) 1px, transparent 1.5px), radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1.5px)', backgroundSize: '9px 9px, 13px 13px', backgroundPosition: '0 0, 4px 6px' }}
      aria-label={board.name}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className={`flex-1 font-display font-bold text-[#2b1a0b] drop-shadow-[0_1px_0_rgba(255,255,255,0.35)] ${large ? 'text-4xl' : 'text-xl'}`}>{board.name}</h3>
        {header}
      </div>
      {board.description && <p className={`mb-3 italic text-[#2b1a0b] ${large ? 'text-xl' : 'text-sm'}`}>{board.description}</p>}
      <ul className={`grid gap-5 ${large ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'}`}>{children}</ul>
    </section>
  );
}

/** leichte, aber stabile Schräglage je Zettel */
export const noteTilt = (id: string) => ((id.split('').reduce((n, c) => n + c.charCodeAt(0), 0) % 7) - 3) * 0.7;

/** DM: Quest anbieten – an alle Spieler oder geheim an einen Charakter, optional mit Frist */
export function OfferDialog({ quest, characters, cal, onClose, onDone }: { quest: QuestDto; characters: { id: string; name: string }[]; cal: CalendarDto | null; onClose: () => void; onDone: (q: QuestDto) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [target, setTarget] = useState<string>('');
  const [hasUntil, setHasUntil] = useState(false);
  const [until, setUntil] = useState(cal ? { year: cal.now.year, month: cal.now.month, day: cal.now.day } : { year: 1, month: 0, day: 1 });
  const [busy, setBusy] = useState(false);
  const months = cal?.config.months ?? Array.from({ length: 12 }, (_, i) => ({ name: String(i + 1), days: 31 }));
  return (
    <Modal open onClose={onClose} title={t('quests.offer.title', { name: quest.title })} size="max-w-lg">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const r = await api.offerQuest(quest.id, { characterId: target || null, until: hasUntil ? until : null });
            toast.success(t(target ? 'quests.offer.sentSecret' : 'quests.offer.sent'));
            onDone(r.quest);
          } catch (err) {
            toast.error(errorMessage(t, err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="space-y-2">
          <legend className="label">{t('quests.offer.to')}</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="offer-target" checked={!target} onChange={() => setTarget('')} />
            {t('quests.offer.toAll')}
          </label>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <input type="radio" name="offer-target" checked={!!target} onChange={() => setTarget(characters[0]?.id ?? '')} disabled={!characters.length} />
            <Lock className="h-4 w-4" />
            {t('quests.offer.toSecret')}
            {!!target && (
              <select className="input !w-auto !py-1" value={target} onChange={(e) => setTarget(e.target.value)} aria-label={t('quests.offer.character')}>
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </label>
          <p className="text-xs text-parchment-700 dark:text-parchment-400">{t(target ? 'quests.offer.secretHint' : 'quests.offer.allHint')}</p>
        </fieldset>
        <fieldset className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={hasUntil} onChange={(e) => setHasUntil(e.target.checked)} />
            {t('quests.offer.hasUntil')}
          </label>
          {hasUntil && (
            <div className="flex flex-wrap items-center gap-2">
              <input type="number" className="input !w-20" min={1} max={months[until.month]?.days ?? 31} value={until.day} onChange={(e) => setUntil({ ...until, day: Math.max(1, Math.min(months[until.month]?.days ?? 31, Number(e.target.value) || 1)) })} aria-label={t('quests.dueDay')} />
              <select className="input !w-auto" value={until.month} onChange={(e) => setUntil({ ...until, month: Number(e.target.value) })} aria-label={t('quests.dueMonth')}>
                {months.map((m, i) => (
                  <option key={i} value={i}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input type="number" className="input !w-28" value={until.year} onChange={(e) => setUntil({ ...until, year: Number(e.target.value) || 0 })} aria-label={t('quests.dueYear')} />
            </div>
          )}
          {hasUntil && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t(cal ? 'quests.offer.untilHint' : 'quests.offer.untilNoCalendar')}</p>}
        </fieldset>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={busy || (!!target && !characters.length)}>
            {busy && <Spinner className="h-4 w-4" />}
            {t('quests.offer.send')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
