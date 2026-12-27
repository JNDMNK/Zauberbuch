import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { AudioLines, Bell, Bomb, CloudLightning, Coins, DoorClosed, DoorOpen, Flame, Hand, Megaphone, PawPrint, Sparkles, Square, Swords, Trash2, Upload, Volume2, X } from 'lucide-react';
import { EFFECTS, type EffectName, type PlayEffect, type SoundDto } from '@zauberbuch/shared';
import { api, uploadSound } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useEffectPlayer } from '../../hooks/useEffectPlayer';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { useStoredFlag } from '../../hooks/useStoredFlag';
import { Spinner } from '../ui';

const ICON: Record<EffectName, typeof Bell> = { doorCreak: DoorOpen, doorSlam: DoorClosed, knock: Hand, thunder: CloudLightning, wolf: PawPrint, roar: Flame, swords: Swords, explosion: Bomb, bell: Bell, horn: Megaphone, magic: Sparkles, coins: Coins };
const TILE = 'flex min-h-[2.75rem] min-w-0 items-center gap-2 rounded-lg border border-parchment-500/60 px-2 py-1 text-left text-sm font-semibold leading-tight transition hover:bg-parchment-200 active:scale-95 dark:border-night-700 dark:hover:bg-night-700';

/** DM-Bereich: Knopf und Leiste für kurze Geräusche, die auf der Tisch-Anzeige über der Musik spielen */
export function SoundboardButton({ storyId }: { storyId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useStoredFlag('zauberbuch.dm.soundboard', false);
  return (
    <>
      <button type="button" className="btn-secondary !py-1" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t('soundboard.title')} title={t('soundboard.hint')}>
        <AudioLines className="h-4 w-4" />
        <span className="hidden sm:inline">{t('soundboard.title')}</span>
      </button>
      {open && <Soundboard key={storyId} storyId={storyId} onClose={() => setOpen(false)} />}
    </>
  );
}

function Soundboard({ storyId, onClose }: { storyId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [own, setOwn] = useState<SoundDto[]>([]);
  const [volume, setVolume] = useState(0.8);
  const [busy, setBusy] = useState(false);
  const [here, setHere] = useStoredFlag('zauberbuch.dm.soundsHere', false);
  const timer = useRef<number | undefined>(undefined);
  const player = useEffectPlayer((id) => `/api/sounds/${id}/file`);
  const fail = useCallback((err: unknown) => toast.error(errorMessage(t, err)), [t, toast]);
  useEffect(() => {
    api.sounds(storyId).then((r) => setOwn(r.sounds.filter((s) => s.kind === 'effect')), fail);
  }, [storyId, fail]);
  const loadVolume = useCallback(() => {
    // während am Regler gezogen wird, gilt der eigene Wert
    if (timer.current === undefined) api.displaySettings(storyId).then((s) => timer.current === undefined && setVolume(s.ambience.effectVolume), () => undefined);
  }, [storyId]);
  useEffect(loadVolume, [loadVolume]);
  useLiveEvent((e) => e.type === 'display' && e.storyId === storyId, loadVolume);

  const play = (input: PlayEffect) => {
    if (here) {
      if ('stop' in input) player.stop();
      else player.play(input, volume).catch(() => toast.error(t('soundboard.unplayable')));
    }
    api.playEffect(storyId, input).then((r) => r.displays === 0 && !here && !('stop' in input) && toast.show(t('soundboard.noDisplay')), fail);
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast.error(t('soundboard.tooBig'));
    setBusy(true);
    try {
      const { sound } = await uploadSound(storyId, f, 'effect');
      setOwn((l) => [...l, sound].sort((a, b) => a.name.localeCompare(b.name)));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <section
      aria-label={t('soundboard.title')}
      data-testid="soundboard"
      className="parchment fixed bottom-[calc(4rem+var(--sab)+var(--turn-bar))] right-[calc(0.5rem+var(--sar))] z-[37] flex max-h-[min(32rem,calc(100dvh-10rem-var(--sat)-var(--sab)-var(--turn-bar)))] w-80 max-w-[calc(100vw-1rem-var(--sal)-var(--sar))] flex-col shadow-xl md:bottom-[calc(1rem+var(--sab))] md:right-[calc(1rem+var(--sar))] print:hidden"
    >
      <header className="flex items-center gap-1 border-b border-parchment-400/60 py-1.5 pl-3 pr-1.5 dark:border-night-700">
        <AudioLines className="h-4 w-4" />
        <h2 className="flex-1 font-display font-bold">{t('soundboard.title')}</h2>
        <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => play({ stop: true })}>
          <Square className="h-3.5 w-3.5" />
          {t('soundboard.stop')}
        </button>
        <button type="button" className="btn-icon" onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>
          <X className="h-5 w-5" />
        </button>
      </header>
      <div className="min-h-0 space-y-2 overflow-y-auto p-2">
        <div className="grid grid-cols-2 gap-1.5">
          {EFFECTS.map((name) => {
            const Icon = ICON[name];
            return (
              <button key={name} type="button" className={TILE} onClick={() => play({ effect: name })}>
                <Icon className="h-4 w-4 shrink-0" />
                {t(`soundboard.effects.${name}`)}
              </button>
            );
          })}
          {own.map((s) => (
            <div key={s.id} className="relative min-w-0">
              <button type="button" className={`${TILE} w-full !pr-8`} onClick={() => play({ soundId: s.id })} title={s.name}>
                <AudioLines className="h-4 w-4 shrink-0" />
                <span className="truncate">{s.name}</span>
              </button>
              <button
                type="button"
                className="btn-icon absolute right-0.5 top-1/2 h-7 w-7 -translate-y-1/2 text-red-700 dark:text-red-400"
                aria-label={t('soundboard.delete', { name: s.name })}
                title={t('common.delete')}
                onClick={() => window.confirm(t('ambience.deleteConfirm', { name: s.name })) && void api.deleteSound(s.id).then(() => setOwn((l) => l.filter((x) => x.id !== s.id)), fail)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
        <label className="btn-ghost w-full cursor-pointer !py-1 text-xs" title={t('soundboard.uploadHint')}>
          {busy ? <Spinner className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}
          {t('soundboard.upload')}
          <input
            type="file"
            accept="audio/*"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void upload(f);
            }}
          />
        </label>
      </div>
      <footer className="space-y-1.5 border-t border-parchment-400/60 px-3 py-2 text-sm dark:border-night-700">
        <label className="flex items-center gap-2">
          <Volume2 className="h-4 w-4 shrink-0" />
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            className="min-w-0 flex-1"
            aria-label={t('soundboard.volume')}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVolume(v);
              window.clearTimeout(timer.current);
              timer.current = window.setTimeout(() => {
                timer.current = undefined;
                api.setAmbience(storyId, { effectVolume: v }).catch(fail);
              }, 250);
            }}
          />
          <span className="w-10 text-right text-xs tabular-nums">{Math.round(volume * 100)} %</span>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} />
          {t('soundboard.here')}
        </label>
      </footer>
      <span hidden data-testid="sound-here" data-last={player.last} />
    </section>,
    document.body,
  );
}
