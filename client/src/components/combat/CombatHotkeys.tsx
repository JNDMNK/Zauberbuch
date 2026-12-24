import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard } from 'lucide-react';
import { Modal } from '../Modal';

interface Options {
  enabled: boolean;
  /** Name der Karte, die gerade am Zug ist (Ziel für Schaden/Heilung) */
  target: string | null;
  onNext: () => void;
  onPrev: () => void;
  /** negativ = Schaden, positiv = Heilung */
  onHp: (delta: number) => void;
  /** Ziel wechseln (Pfeiltasten), zurück auf die Karte am Zug (Esc) */
  onMoveTarget: (dir: 1 | -1) => void;
  onResetTarget: () => void;
  /** Konzentration umschalten (K), Zustände öffnen (Z) */
  onConcentration: () => void;
  onConditions: () => void;
  /** letzte Aktion zurücknehmen (Strg/⌘ + Z) */
  onUndo: () => void;
}

/** Tastatureingaben ignorieren, solange in ein Feld getippt wird oder ein Dialog offen ist */
const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return true;
  return !!document.querySelector('[role="dialog"], [role="alertdialog"]');
};
const blocked = (e: KeyboardEvent) => e.ctrlKey || e.metaKey || e.altKey || typing(e);

/**
 * Kampfhilfe per Tastatur (DM): Leertaste = nächster Zug, Umschalt+Leertaste = zurück,
 * Zahl tippen und Enter/− = Schaden bzw. + = Heilung für die Karte am Zug, Esc = verwerfen, ? = Hilfe.
 */
export function useCombatHotkeys({ enabled, target, onNext, onPrev, onHp, onMoveTarget, onResetTarget, onConcentration, onConditions, onUndo }: Options) {
  const [buffer, setBuffer] = useState('');
  const [help, setHelp] = useState(false);
  const latest = useRef({ target, onNext, onPrev, onHp, buffer, onMoveTarget, onResetTarget, onConcentration, onConditions, onUndo });
  latest.current = { target, onNext, onPrev, onHp, buffer, onMoveTarget, onResetTarget, onConcentration, onConditions, onUndo };
  const idle = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !typing(e)) {
        e.preventDefault();
        if (!e.repeat) latest.current.onUndo();
        return;
      }
      if (blocked(e)) return;
      const { buffer: buf, target: tgt } = latest.current;
      const bump = (next: string) => {
        setBuffer(next);
        window.clearTimeout(idle.current);
        // getippte Zahl verfällt nach 5 Sekunden ohne Eingabe
        if (next) idle.current = window.setTimeout(() => setBuffer(''), 5000);
      };
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        bump('');
        (e.shiftKey ? latest.current.onPrev : latest.current.onNext)();
      } else if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        if (buf.length < 4 && !(buf === '' && e.key === '0')) bump(buf + e.key);
      } else if (e.key === 'Backspace' && buf) {
        e.preventDefault();
        bump(buf.slice(0, -1));
      } else if (e.key === 'Escape') {
        if (buf) bump('');
        else latest.current.onResetTarget();
      } else if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        latest.current.onMoveTarget(e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1);
      } else if ((e.key === 'k' || e.key === 'K') && tgt) {
        e.preventDefault();
        latest.current.onConcentration();
      } else if ((e.key === 'z' || e.key === 'Z') && tgt) {
        e.preventDefault();
        latest.current.onConditions();
      } else if ((e.key === 'Enter' || e.key === '-' || e.key === '+') && buf) {
        e.preventDefault();
        bump('');
        if (tgt) latest.current.onHp(e.key === '+' ? Number(buf) : -Number(buf));
      } else if (e.key === '?') {
        e.preventDefault();
        setHelp(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(idle.current);
    };
  }, [enabled]);
  useEffect(() => {
    if (!enabled) setBuffer('');
  }, [enabled]);

  return { buffer, help, openHelp: () => setHelp(true), closeHelp: () => setHelp(false) };
}

/** Eingeblendete Zahl mit Ziel, solange getippt wird */
export function HotkeyBuffer({ buffer, target }: { buffer: string; target: string | null }) {
  const { t } = useTranslation();
  if (!buffer) return null;
  return (
    <div role="status" aria-live="polite" className="fixed bottom-[calc(6rem+var(--sab))] left-1/2 z-[55] flex -translate-x-1/2 items-center gap-3 rounded-full border border-parchment-500 bg-parchment-50 px-5 py-2.5 shadow-2xl dark:border-night-600 dark:bg-night-800">
      <Keyboard className="h-5 w-5 text-parchment-700 dark:text-parchment-400" />
      <span className="font-display text-2xl font-bold tabular-nums">{buffer}</span>
      <span className="text-sm">
        {target ? (
          <>
            → <strong>{target}</strong> · {t('hotkeys.bufferHint')}
          </>
        ) : (
          t('hotkeys.noTarget')
        )}
      </span>
    </div>
  );
}

export function HotkeyHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const rows: [string[], string][] = [
    [['Leertaste'], t('hotkeys.next')],
    [['⇧', 'Leertaste'], t('hotkeys.prev')],
    [['7', 'Enter'], t('hotkeys.damage')],
    [['7', '−'], t('hotkeys.damage')],
    [['7', '+'], t('hotkeys.heal')],
    [['←', '→'], t('hotkeys.moveTarget')],
    [['K'], t('hotkeys.concentration')],
    [['Z'], t('hotkeys.conditions')],
    [[t('hotkeys.ctrl'), 'Z'], t('hotkeys.undo')],
    [['⌫'], t('hotkeys.backspace')],
    [['Esc'], t('hotkeys.cancelTarget')],
    [['?'], t('hotkeys.help')],
  ];
  const keyName = (k: string) => (k === 'Leertaste' ? t('hotkeys.space') : k);
  return (
    <Modal open={open} onClose={onClose} title={t('hotkeys.title')} size="max-w-md">
      <p className="mb-3 text-sm text-parchment-700 dark:text-parchment-400">{t('hotkeys.intro')}</p>
      <table className="w-full text-sm">
        <tbody>
          {rows.map(([keys, what], i) => (
            <tr key={i} className="border-t border-parchment-300/60 dark:border-night-700">
              <td className="whitespace-nowrap py-1.5 pr-4">
                {keys.map((k, j) => (
                  <span key={j}>
                    {j > 0 && <span className="mx-1 opacity-60">{k === 'Enter' || k === '−' || k === '+' ? t('hotkeys.then') : k === '→' ? '/' : '+'}</span>}
                    <kbd className="rounded border border-parchment-500 bg-white px-1.5 py-0.5 font-mono text-xs shadow-sm dark:border-night-600 dark:bg-night-900">{keyName(k)}</kbd>
                  </span>
                ))}
              </td>
              <td className="py-1.5">{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-parchment-700 dark:text-parchment-400">{t('hotkeys.note')}</p>
    </Modal>
  );
}
