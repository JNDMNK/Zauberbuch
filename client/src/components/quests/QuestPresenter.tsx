import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Lock, Megaphone } from 'lucide-react';
import type { QuestBoardDto, QuestDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useLiveEventRaw } from '../../hooks/useLiveEvents';
import { Modal } from '../Modal';
import { Markdown } from '../Markdown';
import { CorkBoard, QuestNote, RespondButtons, noteTilt } from './QuestBits';

type Shown = { kind: 'offer'; storyId: string; quest: QuestDto } | { kind: 'board'; storyId: string; board: QuestBoardDto; quests: QuestDto[] };

/**
 * Öffnet neue Quest-Angebote und ein gerade geöffnetes schwarzes Brett sofort groß (auf jeder Seite der App);
 * die Spieler nehmen direkt dort an oder lehnen ab.
 */
export function QuestPresenter() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [shown, setShown] = useState<Shown | null>(null);
  useLiveEventRaw((e) => {
    if (!user || (e.type !== 'quest_offer' && e.type !== 'quest_board')) return;
    api.quests(e.storyId).then(
      (r) => {
        if (e.type === 'quest_offer') {
          const quest = r.quests.find((q) => q.id === e.questId && q.offer?.open && !q.myResponse);
          if (quest) setShown({ kind: 'offer', storyId: e.storyId, quest });
        } else {
          const board = r.boards.find((b) => b.id === e.boardId && b.open);
          if (board) setShown({ kind: 'board', storyId: e.storyId, board, quests: r.quests.filter((q) => q.boardId === board.id && q.offer?.open && !q.myResponse) });
        }
      },
      () => undefined,
    );
  });
  if (!shown) return null;
  const close = () => setShown(null);
  if (shown.kind === 'offer') {
    const q = shown.quest;
    return (
      <Modal open onClose={close} title={q.secretFor ? t('quests.offer.secretTitle') : t('quests.offer.popupTitle')} size="max-w-lg">
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-sm">
            {q.secretFor ? <Lock className="h-4 w-4" /> : <Megaphone className="h-4 w-4" />}
            {t('quests.offer.from', { giver: q.giver || t('quests.offer.someone') })}
          </p>
          <h3 className="font-display text-2xl font-bold">{q.title}</h3>
          {q.reward && <p className="font-semibold">{t('quests.offer.rewardLine', { reward: q.reward })}</p>}
          {q.description && <Markdown className="text-sm">{q.description}</Markdown>}
          {q.secretFor && <p className="text-xs text-violet-800 dark:text-violet-300">{t('quests.offer.secretPopupHint', { name: q.secretFor })}</p>}
          <RespondButtons quest={q} onDone={close} />
        </div>
      </Modal>
    );
  }
  return (
    <Modal open onClose={close} title={t('quests.board.popupTitle')} size="max-w-5xl">
      <div className="space-y-3">
        <CorkBoard board={shown.board}>
          {shown.quests.length === 0 ? (
            <li className="col-span-full rounded bg-[#f6ecd2]/80 p-4 text-center text-sm italic text-ink">{t('quests.board.empty')}</li>
          ) : (
            shown.quests.map((q) => (
              <QuestNote key={q.id} quest={q} rotate={noteTilt(q.id)}>
                <RespondButtons quest={q} onDone={(nq) => setShown((s) => (s && s.kind === 'board' ? { ...s, quests: s.quests.filter((x) => x.id !== nq.id) } : s))} ignoreLabel />
              </QuestNote>
            ))
          )}
        </CorkBoard>
        <div className="flex justify-end gap-2">
          <Link to={`/board/${shown.storyId}?tab=quests`} className="btn-ghost" onClick={close}>
            {t('quests.board.toQuests')}
          </Link>
          <button type="button" className="btn-secondary" onClick={close}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
