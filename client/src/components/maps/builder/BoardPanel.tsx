import { useTranslation } from 'react-i18next';
import type { QuestBoardDto, Thing } from '@zauberbuch/shared';

/** gewähltes schwarzes Brett: welches Brett der Quests daran hängt und ob Spieler es selbst öffnen dürfen */
export function BoardPanel({ boards, link, onChange }: { /** null = lädt noch */ boards: QuestBoardDto[] | null; link: Thing['board']; onChange: (b: Thing['board'] | null) => void }) {
  const { t } = useTranslation();
  // ein inzwischen gelöschtes Brett gilt als nicht verknüpft
  const linked = link && (!boards || boards.some((b) => b.id === link.id)) ? link : undefined;
  return (
    <section className="shrink-0 space-y-1.5 rounded-lg border border-parchment-400/60 p-2 text-sm dark:border-night-700" aria-label={t('maps.board.board')} data-testid="board-panel">
      {boards?.length === 0 ? (
        <p>{t('maps.board.noBoards')}</p>
      ) : (
        <label className="block">
          <span className="label">{t('maps.board.link')}</span>
          <select className="input min-h-11" disabled={!boards} value={linked?.id ?? ''} onChange={(e) => onChange(e.target.value ? { id: e.target.value, players: linked?.players ?? true } : null)}>
            <option value="">{t('maps.board.none')}</option>
            {boards?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {linked && (
        <>
          <p className="text-xs opacity-80">{t('maps.board.hint')}</p>
          <label className="flex min-h-11 items-start gap-2.5 py-1">
            <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={linked.players} onChange={(e) => onChange({ ...linked, players: e.target.checked })} />
            <span>
              {t('maps.board.players')}
              <span className="block text-xs opacity-80">{t('maps.board.playersHint')}</span>
            </span>
          </label>
        </>
      )}
    </section>
  );
}
