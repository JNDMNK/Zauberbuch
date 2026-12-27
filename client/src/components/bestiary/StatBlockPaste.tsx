import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ClipboardPaste, TriangleAlert } from 'lucide-react';
import { MAX_STATBLOCK_TEXT, parseStatBlock, type ParsedStatBlock, type StatBlockField } from '@zauberbuch/shared';

/** Kopierten Werteblock einlesen: zeigt vorab, was erkannt wurde, und füllt auf Knopfdruck das Formular */
export function StatBlockPaste({ onApply }: { onApply: (p: ParsedStatBlock) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [applied, setApplied] = useState<ParsedStatBlock | null>(null);
  const parsed = useMemo(() => (text.trim() ? parseStatBlock(text) : null), [text]);
  const shown = open ? parsed : applied;

  const label = (k: StatBlockField) => {
    if (k === 'name') return t('combat.monsterName');
    if (k === 'ac' || k === 'hp') return t(`combat.${k}`);
    if (k === 'description') return t('bestiary.description');
    if (k === 'abilities') return t('bestiary.stats.groupAbilities');
    return t(`bestiary.stats.${k}`);
  };

  const apply = () => {
    if (!parsed) return;
    onApply(parsed);
    setApplied(parsed);
    setText('');
    setOpen(false);
  };

  return (
    <section className="rounded-lg border border-sky-700/40 bg-sky-50/60 p-3 dark:border-sky-700/50 dark:bg-sky-950/20" data-testid="statblock-paste">
      <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ClipboardPaste className="h-5 w-5" />
        <span className="flex-1 font-display font-bold">{t('bestiary.paste.title')}</span>
        <span className="text-sm underline">{open ? t('builder.close') : t('builder.open')}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-2">
          <label htmlFor="b-paste" className="block text-sm text-parchment-700 dark:text-parchment-400">
            {t('bestiary.paste.hint')}
          </label>
          <textarea id="b-paste" className="input min-h-[9rem] text-sm" rows={8} autoFocus value={text} maxLength={MAX_STATBLOCK_TEXT} onChange={(e) => setText(e.target.value)} placeholder={t('bestiary.paste.placeholder')} />
          {text.trim() && !parsed && <p className="text-sm text-amber-800 dark:text-amber-300">{t('bestiary.paste.nothing')}</p>}
        </div>
      )}
      {!open && applied && <p className="mt-2 text-sm font-semibold">{t('bestiary.paste.applied')}</p>}
      {shown && (
        <div className="mt-2 space-y-1 text-sm" aria-live="polite" data-testid="statblock-paste-result">
          {open && (
            <p className="flex items-start gap-1.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-700 dark:text-green-400" />
              <span className="min-w-0 break-words">{t('bestiary.paste.found', { list: shown.found.map(label).join(', ') })}</span>
            </p>
          )}
          {shown.missing.length > 0 && (
            <p className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{t('bestiary.paste.missing', { list: shown.missing.map(label).join(', ') })}</span>
            </p>
          )}
          {shown.unread.length > 0 && (
            <details open>
              <summary className="cursor-pointer text-amber-800 dark:text-amber-300">{t('bestiary.paste.unread', { count: shown.unread.length })}</summary>
              <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded bg-parchment-200/40 p-2 text-xs dark:bg-night-900/40">{shown.unread.join('\n')}</p>
            </details>
          )}
        </div>
      )}
      {open && (
        <div className="mt-3 flex justify-end">
          <button type="button" className="btn-primary" disabled={!parsed} onClick={apply}>
            <ClipboardPaste className="h-4 w-4" />
            {t('bestiary.paste.apply')}
          </button>
        </div>
      )}
    </section>
  );
}
