import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Check, Dices, ImagePlus, LogOut, MessageCircle, Paperclip, Pencil, Plus, Reply, Send, Settings, SmilePlus, Trash2, Users, X } from 'lucide-react';
import { CHAT_REACTIONS, findMentions, type ChatDice, type ChatGroupDto, type ChatMessageDto, type ChatStoryDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useActiveStory } from '../../hooks/useActiveStory';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Markdown } from '../Markdown';
import { Spinner } from '../ui';
import { Avatar, avatarFromFile } from '../Avatar';
import { resizeImage } from '../sheet/ImageField';

// Sicherheitsnetz; neue Nachrichten kommen normalerweise sofort per Live-Ereignis
const UNREAD_POLL_MS = 120_000;
const STORY_POLL_MS = 60_000;
const MESSAGES_POLL_MS = 30_000;

interface ChatCtx {
  open: boolean;
  unread: number;
  unreadByStory: Record<string, number>;
  /** Chat öffnen, optional für eine Geschichte und „als Charakter“ */
  openChat: (opts?: { storyId?: string | null; characterId?: string | null }) => void;
  close: () => void;
  /** Würfelwurf zum Senden vormerken und den Chat öffnen */
  shareDice: (dice: ChatDice, characterId?: string) => void;
  refreshUnread: () => void;
}
const Ctx = createContext<ChatCtx | null>(null);
export const useChat = () => useContext(Ctx);

/**
 * Chat je Geschichte: private Zweiergespräche zwischen Mitgliedern (Spieler ↔ DM, Spieler ↔ Spieler).
 * Stellt Zustand und Ungelesen-Zähler bereit und zeigt das Chatfenster am rechten Rand.
 */
export function ChatProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<{ storyId: string | null; characterId: string | null; dice: ChatDice | null; key: number }>({ storyId: null, characterId: null, dice: null, key: 0 });
  const [unread, setUnread] = useState({ total: 0, byStory: {} as Record<string, number> });

  // Aus einer Push-Nachricht geöffnet: /?chat=<Geschichte> öffnet den Chat dieser Geschichte
  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const storyId = params.get('chat');
    if (!storyId) return;
    params.delete('chat');
    window.history.replaceState(null, '', `${window.location.pathname}${params.size ? `?${params}` : ''}`);
    setStart((s) => ({ storyId, characterId: null, dice: null, key: s.key + 1 }));
    setOpen(true);
  }, [user]);

  const refreshUnread = useCallback(() => {
    if (!user) return;
    api.chatUnread().then(setUnread, () => undefined);
  }, [user]);
  useLiveEvent((e) => e.type === 'chat', refreshUnread);
  useEffect(() => {
    if (!user) return;
    refreshUnread();
    const id = window.setInterval(refreshUnread, UNREAD_POLL_MS);
    return () => window.clearInterval(id);
  }, [user, refreshUnread]);

  const value = useMemo<ChatCtx>(
    () => ({
      open,
      unread: unread.total,
      unreadByStory: unread.byStory,
      openChat: (opts) => {
        setStart((s) => ({ storyId: opts?.storyId ?? null, characterId: opts?.characterId ?? null, dice: null, key: s.key + 1 }));
        setOpen(true);
      },
      close: () => setOpen(false),
      shareDice: (dice, characterId) => {
        setStart((s) => ({ storyId: null, characterId: characterId ?? null, dice, key: s.key + 1 }));
        setOpen(true);
      },
      refreshUnread,
    }),
    [open, unread, refreshUnread],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {open && user && createPortal(<ChatPanel key={start.key} start={start} onClose={() => (setOpen(false), refreshUnread())} />, document.body)}
    </Ctx.Provider>
  );
}

/** Sprechblase mit Zähler in der Kopfzeile */
export function ChatButton() {
  const { t } = useTranslation();
  const chat = useChat();
  if (!chat) return null;
  const label = chat.unread > 0 ? t('chat.unread', { count: chat.unread }) : t('chat.title');
  return (
    <button type="button" className="btn-icon relative" onClick={() => (chat.open ? chat.close() : chat.openChat())} aria-label={label} title={label} aria-expanded={chat.open}>
      <MessageCircle className="h-5 w-5" />
      {chat.unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 min-w-[1.1rem] rounded-full bg-red-700 px-1 text-center text-[0.65rem] font-bold leading-[1.1rem] text-white">{chat.unread > 9 ? '9+' : chat.unread}</span>
      )}
    </button>
  );
}

/** Gesprächsziel: Zweiergespräch mit einem Mitglied oder eine Gruppe */
type Target = { kind: 'user'; id: string } | { kind: 'group'; id: string };
type View = { mode: 'list' } | { mode: 'chat'; target: Target } | { mode: 'group-form'; groupId: string | null };

function ChatPanel({ start, onClose }: { start: { storyId: string | null; characterId: string | null; dice: ChatDice | null }; onClose: () => void }) {
  const { t } = useTranslation();
  const chat = useChat()!;
  const { story: activeStory, stories } = useActiveStory();
  const [storyId, setStoryId] = useState<string>(start.storyId ?? activeStory?.id ?? '');
  const [data, setData] = useState<ChatStoryDto | null>(null);
  const [view, setView] = useState<View>({ mode: 'list' });
  const [portraits, setPortraits] = useState<Record<string, string>>({});
  const [pendingDice, setPendingDice] = useState<ChatDice | null>(start.dice);
  // „Schreiben als“: je Geschichte auf dem Server gemerkt; gilt, bis man es selbst ändert
  const [asCharacter, setAsCharacter] = useState('');
  const appliedFor = useRef<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  // Ohne Vorgabe: aktive Geschichte, sonst die erste
  useEffect(() => {
    if (!storyId && stories?.length) setStoryId(activeStory?.id ?? stories[0].id);
  }, [stories, activeStory, storyId]);

  const loadStory = useCallback(async () => {
    if (!storyId) return;
    await api.chatStory(storyId).then(setData, setError);
  }, [storyId]);
  useEffect(() => {
    setData(null);
    setView({ mode: 'list' });
    setPortraits({});
    if (!storyId) return;
    void loadStory();
    api.chatPortraits(storyId).then((r) => setPortraits(r.portraits), () => undefined);
    const id = window.setInterval(loadStory, STORY_POLL_MS);
    return () => window.clearInterval(id);
  }, [storyId, loadStory]);
  useLiveEvent((e) => e.type === 'chat' && e.storyId === storyId, loadStory);
  // Als-Charakter-Auswahl nur mit eigenen Charakteren dieser Geschichte
  useEffect(() => {
    if (data && asCharacter && !data.myCharacters.some((c) => c.id === asCharacter)) setAsCharacter('');
  }, [data, asCharacter]);
  const chooseAs = useCallback(
    (characterId: string) => {
      setAsCharacter(characterId);
      api.chatSpeakAs(storyId, characterId || null).catch(() => undefined);
    },
    [storyId],
  );
  // Beim ersten Laden einer Geschichte: gespeicherte Wahl übernehmen. Wurde der Chat ausdrücklich als ein Charakter
  // geöffnet (Charakterbogen, Würfelbecher), gilt dieser – und wird ebenfalls gemerkt.
  useEffect(() => {
    if (!data || appliedFor.current === data.storyId) return;
    appliedFor.current = data.storyId;
    const explicit = start.characterId && data.myCharacters.some((c) => c.id === start.characterId) ? start.characterId : null;
    if (explicit && explicit !== data.speakAs) chooseAs(explicit);
    else setAsCharacter(explicit ?? data.speakAs ?? '');
  }, [data, start.characterId, chooseAs]);
  // Aus einer Gruppe entfernt oder Gruppe gelöscht → zurück zur Übersicht
  useEffect(() => {
    if (!data) return;
    const gid = view.mode === 'chat' && view.target.kind === 'group' ? view.target.id : view.mode === 'group-form' ? view.groupId : null;
    if (gid && !data.groups.some((g) => g.id === gid)) setView({ mode: 'list' });
  }, [data, view]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /**
   * Bild eines Mitglieds: Ist oben eine Geschichte gewählt, zuerst sein Charakterbild in dieser Geschichte,
   * sonst das Profilbild; in „Allgemein“ umgekehrt. Ohne beides der Anfangsbuchstabe.
   */
  const pic = useCallback(
    (userId: string): string | null => {
      const p = data?.people[userId];
      const character = p?.characterId ? (portraits[p.characterId] ?? null) : null;
      const profile = p?.avatarUrl ?? null;
      return activeStory ? (character ?? profile) : (profile ?? character);
    },
    [data, portraits, activeStory],
  );

  const target = view.mode === 'chat' ? view.target : null;
  const contact = target?.kind === 'user' ? (data?.contacts.find((c) => c.userId === target.id) ?? null) : null;
  const group = target?.kind === 'group' ? (data?.groups.find((g) => g.id === target.id) ?? null) : null;
  const back = () => (setView({ mode: 'list' }), void loadStory());
  const title = view.mode === 'group-form' ? t(view.groupId ? 'chat.group.settings' : 'chat.group.new') : contact ? contact.username : group ? group.name : t('chat.title');
  const subtitle = contact?.role ? t(`storyRole.${contact.role}`) : group ? group.members.map((m) => m.username).join(', ') : '';
  const unreadTotal = (d: ChatStoryDto) => d.contacts.length + d.groups.length;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30 sm:bg-black/20" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-label={t('chat.title')} className="flex h-full w-full flex-col border-l border-parchment-400/70 bg-parchment-50 pb-[var(--sab)] pl-[var(--sal)] pr-[var(--sar)] pt-[var(--sat)] shadow-2xl dark:border-night-700 dark:bg-night-800 sm:w-[calc(28rem+var(--sar))] sm:pl-0">
        <header className="flex items-center gap-2 border-b border-parchment-400/60 px-3 py-2.5 dark:border-night-700">
          {view.mode !== 'list' ? (
            <button type="button" className="btn-icon" onClick={back} aria-label={t('chat.back')} title={t('chat.back')}>
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : (
            <MessageCircle className="ml-1 h-5 w-5" />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-lg font-bold">{title}</h2>
            {subtitle && <p className="truncate text-xs text-parchment-700 dark:text-parchment-400">{subtitle}</p>}
          </div>
          {group && (
            <button type="button" className="btn-icon" onClick={() => setView({ mode: 'group-form', groupId: group.id })} aria-label={t('chat.group.settings')} title={t('chat.group.settings')}>
              <Settings className="h-5 w-5" />
            </button>
          )}
          <button type="button" className="btn-icon" onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>
            <X className="h-5 w-5" />
          </button>
        </header>
        {view.mode === 'list' && (stories?.length ?? 0) > 0 && (
          <div className="border-b border-parchment-400/60 px-3 py-2 dark:border-night-700">
            <label htmlFor="chat-story" className="sr-only">
              {t('chat.story')}
            </label>
            <select id="chat-story" className="input" value={storyId} onChange={(e) => setStoryId(e.target.value)}>
              {stories!.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {chat.unreadByStory[s.id] ? ` (${chat.unreadByStory[s.id]})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        {pendingDice && view.mode === 'list' && (
          <p className="flex items-center gap-2 border-b border-parchment-400/60 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-night-700 dark:bg-amber-950/40 dark:text-amber-200">
            <Dices className="h-4 w-4 shrink-0" />
            <span className="flex-1">{t('chat.pickForDice', { expression: pendingDice.expression, total: pendingDice.total })}</span>
            <button type="button" className="btn-icon !p-1" onClick={() => setPendingDice(null)} aria-label={t('chat.removeDice')}>
              <X className="h-4 w-4" />
            </button>
          </p>
        )}

        <div className="min-h-0 flex-1">
          {stories && stories.length === 0 ? (
            <p className="p-6 text-center italic text-parchment-700 dark:text-parchment-400">{t('chat.noStories')}</p>
          ) : error ? (
            <p className="p-6 text-center text-red-700 dark:text-red-400">{errorMessage(t, error)}</p>
          ) : !data ? (
            <div className="flex justify-center p-6">
              <Spinner />
            </div>
          ) : view.mode === 'group-form' ? (
            <GroupForm
              pic={pic}
              storyId={storyId}
              data={data}
              group={view.groupId ? (data.groups.find((g) => g.id === view.groupId) ?? null) : null}
              onDone={async (groupId) => {
                await loadStory();
                setView(groupId ? { mode: 'chat', target: { kind: 'group', id: groupId } } : { mode: 'list' });
              }}
            />
          ) : target && (contact || group) ? (
            <Conversation
              key={`${target.kind}:${target.id}`}
              storyId={storyId}
              target={target}
              title={contact?.username ?? group?.name ?? ''}
              data={data}
              portraits={portraits}
              pic={pic}
              asCharacter={asCharacter}
              setAsCharacter={chooseAs}
              pendingDice={pendingDice}
              clearDice={() => setPendingDice(null)}
              onRead={chat.refreshUnread}
            />
          ) : unreadTotal(data) === 0 ? (
            <p className="p-6 text-center italic text-parchment-700 dark:text-parchment-400">{t('chat.noContacts')}</p>
          ) : (
            <div className="h-full overflow-y-auto">
              <div className="flex items-center gap-2 bg-parchment-100/70 px-3 py-1.5 dark:bg-night-900/40">
                <h3 className="flex flex-1 items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-parchment-700 dark:text-parchment-400">
                  <Users className="h-3.5 w-3.5" />
                  {t('chat.group.title')}
                </h3>
                {!data.archived && data.contacts.length > 0 && (
                  <button type="button" className="btn-ghost !px-2 !py-0.5 text-sm" onClick={() => setView({ mode: 'group-form', groupId: null })}>
                    <Plus className="h-4 w-4" />
                    {t('chat.group.new')}
                  </button>
                )}
              </div>
              {data.groups.length === 0 ? (
                <p className="px-3 py-2 text-sm italic text-parchment-700 dark:text-parchment-400">{t('chat.group.none')}</p>
              ) : (
                <ul className="divide-y divide-parchment-300/70 dark:divide-night-700">
                  {data.groups.map((g) => (
                    <li key={g.id}>
                      <ListRow
                        avatar={<GroupImage src={g.imageUrl} />}
                        name={g.name}
                        extra={t('chat.group.memberCount', { count: g.members.length })}
                        preview={g.last ? `${g.last.mine ? t('chat.you') : g.last.sender}: ${g.last.body || t('chat.deleted')}` : t('chat.noMessages')}
                        unread={g.unread}
                        onClick={() => setView({ mode: 'chat', target: { kind: 'group', id: g.id } })}
                      />
                    </li>
                  ))}
                </ul>
              )}
              <h3 className="bg-parchment-100/70 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-parchment-700 dark:bg-night-900/40 dark:text-parchment-400">{t('chat.direct')}</h3>
              <ul className="divide-y divide-parchment-300/70 dark:divide-night-700">
                {data.contacts.map((c) => (
                  <li key={c.userId}>
                    <ListRow
                      avatar={<Avatar src={pic(c.userId)} name={c.username} fallbackCls={c.role === 'dm' ? 'bg-red-800 text-white' : undefined} />}
                      name={c.username}
                      extra={c.role ? t(`storyRole.${c.role}`) : ''}
                      preview={c.last ? `${c.last.mine ? `${t('chat.you')}: ` : ''}${c.last.body || t('chat.deleted')}` : t('chat.noMessages')}
                      unread={c.unread}
                      onClick={() => setView({ mode: 'chat', target: { kind: 'user', id: c.userId } })}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {view.mode === 'list' && data && <p className="border-t border-parchment-400/60 px-3 py-2 text-xs text-parchment-700 dark:border-night-700 dark:text-parchment-400">{t('chat.privacy')}</p>}
      </aside>
    </div>
  );
}

function ListRow({ avatar, name, extra, preview, unread, onClick }: { avatar: ReactNode; name: string; extra: string; preview: string; unread: number; onClick: () => void }) {
  return (
    <button type="button" className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-parchment-200/60 dark:hover:bg-night-700/60" onClick={onClick}>
      {avatar}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={`truncate ${unread ? 'font-bold' : 'font-semibold'}`}>{name}</span>
          {extra && <span className="shrink-0 text-xs text-parchment-700 dark:text-parchment-400">{extra}</span>}
        </span>
        <span className="block truncate text-sm text-parchment-700 dark:text-parchment-400">{preview}</span>
      </span>
      {unread > 0 && <span className="min-w-[1.4rem] rounded-full bg-red-700 px-1.5 text-center text-xs font-bold leading-[1.4rem] text-white">{unread}</span>}
    </button>
  );
}

/**
 * Gruppe anlegen bzw. verwalten. Besitzer und Gruppenadmins ändern Name, Bild und Mitglieder; nur der Besitzer ernennt
 * Admins und löscht die Gruppe. Andere Mitglieder sehen die Mitglieder und können die Gruppe verlassen.
 */
function GroupForm({ storyId, data, group, pic, onDone }: { storyId: string; data: ChatStoryDto; group: ChatGroupDto | null; pic: (userId: string) => string | null; onDone: (groupId: string | null) => void | Promise<void> }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const manage = !group || group.canManage;
  const isOwner = !group || group.isOwner;
  const ownerId = group?.ownerId ?? user?.id ?? null;
  const [name, setName] = useState(group?.name ?? '');
  const [members, setMembers] = useState<Set<string>>(() => new Set(group?.members.map((m) => m.userId).filter((id) => id !== user?.id) ?? []));
  const [admins, setAdmins] = useState<Set<string>>(() => new Set(group?.members.filter((m) => m.isAdmin).map((m) => m.userId) ?? []));
  // Bild: für neue Gruppen erst nach dem Anlegen hochladen; undefined = unverändert
  const [image, setImage] = useState<string | null | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'leave' | 'delete' | null>(null);
  const flip = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  // Admins können Besitzer und andere Admins nicht entfernen
  const locked = (id: string) => !isOwner && (id === ownerId || (group?.members.some((m) => m.userId === id && m.isAdmin) ?? false));
  const shownImage = image === undefined ? (group?.imageUrl ?? null) : image;

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    try {
      await onDone(await fn());
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      const input = { name: name.trim(), memberIds: [...members], ...(isOwner ? { adminIds: [...admins].filter((id) => members.has(id)) } : {}) };
      const id = group ? (await api.updateChatGroup(group.id, input)).group.id : (await api.createChatGroup(storyId, input)).group.id;
      if (image !== undefined) await api.setChatGroupImage(id, image);
      return id;
    });
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setImage(await avatarFromFile(file));
    } catch {
      toast.error(t('sheet.imageError'));
    }
  };

  const badge = (id: string) =>
    id === ownerId ? (
      <span className="rounded-full bg-amber-200 px-1.5 text-[0.65rem] font-bold uppercase text-amber-900 dark:bg-amber-900 dark:text-amber-100">{t('chat.group.owner')}</span>
    ) : group?.members.some((m) => m.userId === id && m.isAdmin) ? (
      <span className="rounded-full bg-emerald-200 px-1.5 text-[0.65rem] font-bold uppercase text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100">{t('chat.group.admin')}</span>
    ) : null;

  const leaveDelete = group && (
    <div className="flex flex-wrap items-center gap-2 border-t border-parchment-300/70 pt-3 dark:border-night-700">
      {confirm ? (
        <>
          <span className="text-sm">{t(confirm === 'delete' ? 'chat.group.confirmDelete' : 'chat.group.confirmLeave')}</span>
          <button type="button" className="btn-danger" disabled={busy} onClick={() => run(async () => (confirm === 'delete' ? await api.deleteChatGroup(group.id) : await api.leaveChatGroup(group.id), null))}>
            {t(confirm === 'delete' ? 'chat.group.delete' : 'chat.group.leave')}
          </button>
          <button type="button" className="btn-secondary" onClick={() => setConfirm(null)}>
            {t('common.cancel')}
          </button>
        </>
      ) : (
        <>
          <button type="button" className="btn-secondary" onClick={() => setConfirm('leave')}>
            <LogOut className="h-4 w-4" />
            {t('chat.group.leave')}
          </button>
          {group.isOwner && (
            <button type="button" className="btn-secondary text-red-700 dark:text-red-400" onClick={() => setConfirm('delete')}>
              <Trash2 className="h-4 w-4" />
              {t('chat.group.delete')}
            </button>
          )}
        </>
      )}
    </div>
  );

  if (!manage && group) {
    return (
      <div className="h-full space-y-3 overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <GroupImage src={group.imageUrl} className="h-16 w-16" />
          <p className="font-display text-xl font-bold">{group.name}</p>
        </div>
        <h3 className="font-semibold">{t('chat.group.members')}</h3>
        <ul className="space-y-1">
          {group.members.map((m) => (
            <li key={m.userId} className="flex items-center gap-2">
              <Avatar src={pic(m.userId)} name={m.username} className="h-7 w-7 text-xs" />
              {m.username}
              {m.role && <span className="text-xs text-parchment-700 dark:text-parchment-400">{t(`storyRole.${m.role}`)}</span>}
              {badge(m.userId)}
            </li>
          ))}
        </ul>
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('chat.group.onlyCreator')}</p>
        {leaveDelete}
      </div>
    );
  }

  return (
    <form
      className="flex h-full flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && members.size) void save();
      }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <GroupImage src={shownImage} className="h-16 w-16" />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary !py-1 text-sm" onClick={() => fileRef.current?.click()}>
              <ImagePlus className="h-4 w-4" />
              {t(shownImage ? 'chat.group.imageChange' : 'chat.group.imageAdd')}
            </button>
            {shownImage && (
              <button type="button" className="btn-secondary !py-1 text-sm text-red-700 dark:text-red-400" onClick={() => setImage(null)}>
                <Trash2 className="h-4 w-4" />
                {t('chat.group.imageRemove')}
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={onFile} tabIndex={-1} aria-label={t('chat.group.imageAdd')} />
        </div>
        <div>
          <label htmlFor="chat-group-name" className="mb-1 block text-sm font-semibold">
            {t('chat.group.name')}
          </label>
          <input id="chat-group-name" className="input" value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} placeholder={t('chat.group.namePlaceholder')} />
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">{t('chat.group.members')}</legend>
          <div className="flex flex-wrap gap-2">
            {data.contacts.map((c) => (
              <label key={c.userId} className="chip-check">
                <input type="checkbox" checked={members.has(c.userId) || locked(c.userId)} disabled={locked(c.userId)} onChange={() => setMembers((m) => flip(m, c.userId))} />
                {c.username}
                {c.role === 'dm' && <span className="text-xs opacity-70">({t('storyRole.dm')})</span>}
                {group && badge(c.userId)}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">{t(isOwner ? 'chat.group.hint' : 'chat.group.hintAdmin')}</p>
        </fieldset>
        {isOwner && members.size > 0 && (
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">{t('chat.group.admins')}</legend>
            <div className="flex flex-wrap gap-2">
              {data.contacts
                .filter((c) => members.has(c.userId))
                .map((c) => (
                  <label key={c.userId} className="chip-check">
                    <input type="checkbox" checked={admins.has(c.userId)} onChange={() => setAdmins((a) => flip(a, c.userId))} />
                    {c.username}
                  </label>
                ))}
            </div>
            <p className="mt-2 text-xs text-parchment-700 dark:text-parchment-400">{t('chat.group.adminsHint')}</p>
          </fieldset>
        )}
        {leaveDelete}
      </div>
      <div className="border-t border-parchment-400/60 px-4 py-3 dark:border-night-700">
        <button type="submit" className="btn-primary w-full" disabled={busy || !name.trim() || members.size === 0}>
          {busy ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}
          {t(group ? 'common.save' : 'chat.group.create')}
        </button>
      </div>
    </form>
  );
}

/** Gruppenbild oder Gruppensymbol */
function GroupImage({ src, className = 'h-10 w-10' }: { src: string | null | undefined; className?: string }) {
  if (src) return <img src={src} alt="" className={`${className} shrink-0 rounded-full object-cover`} />;
  return (
    <span className={`${className} grid shrink-0 place-items-center rounded-full bg-emerald-800 text-white`}>
      <Users className="h-1/2 w-1/2" />
    </span>
  );
}

function Conversation({
  storyId,
  target,
  title,
  data,
  portraits,
  pic,
  asCharacter,
  setAsCharacter,
  pendingDice,
  clearDice,
  onRead,
}: {
  storyId: string;
  target: Target;
  title: string;
  data: ChatStoryDto;
  portraits: Record<string, string>;
  pic: (userId: string) => string | null;
  asCharacter: string;
  setAsCharacter: (v: string) => void;
  pendingDice: ChatDice | null;
  clearDice: () => void;
  onRead: () => void;
}) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessageDto[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessageDto | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const since = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const partnerName = title;
  const isGroup = target.kind === 'group';
  // @Erwähnungen nur in Gruppen: Mitglieder außer mir
  const memberNames = isGroup ? (data.groups.find((g) => g.id === target.id)?.members ?? []).map((m) => m.username).filter((n) => n !== user?.username) : [];
  const mentionQuery = isGroup ? /(?:^|\s)@([\p{L}\p{N}_.-]*)$/u.exec(text)?.[1] : undefined;
  const mentionOptions = mentionQuery !== undefined ? memberNames.filter((n) => n.toLocaleLowerCase('de').startsWith(mentionQuery.toLocaleLowerCase('de'))).slice(0, 6) : [];
  const insertMention = (name: string) => {
    setText((v) => v.replace(/@([\p{L}\p{N}_.-]*)$/u, `@${name} `));
    inputRef.current?.focus();
  };
  const tickRef = useRef<() => Promise<void>>(async () => undefined);
  useLiveEvent((e) => e.type === 'chat' && e.storyId === storyId, () => void tickRef.current());

  const merge = (incoming: ChatMessageDto[]) =>
    setMessages((list) => {
      const map = new Map((list ?? []).map((m) => [m.id, m]));
      for (const m of incoming) map.set(m.id, m);
      return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    });

  useEffect(() => {
    let alive = true;
    since.current = null;
    setMessages(null);
    const tick = async () => {
      try {
        const r = isGroup ? await api.chatGroupMessages(target.id, since.current ?? undefined) : await api.chatMessages(storyId, target.id, since.current ?? undefined);
        if (!alive) return;
        if (since.current === null) {
          setMessages(r.messages);
          setHasMore(r.hasMore);
        } else if (r.messages.length) merge(r.messages);
        if (r.messages.some((m) => m.senderId !== user?.id)) onRead();
        since.current = r.serverTime;
      } catch {
        /* nächster Versuch beim nächsten Takt */
      }
    };
    tickRef.current = tick;
    void tick();
    const id = window.setInterval(tick, MESSAGES_POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [storyId, target.kind, target.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Ältere Seite oben anhängen; die Leseposition bleibt stehen */
  const loadOlder = async () => {
    const first = messages?.[0];
    const el = listRef.current;
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const r = isGroup ? await api.chatGroupMessages(target.id, undefined, first.createdAt) : await api.chatMessages(storyId, target.id, undefined, first.createdAt);
      const height = el?.scrollHeight ?? 0;
      stick.current = false;
      merge(r.messages);
      setHasMore(r.hasMore);
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - height;
      });
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setLoadingOlder(false);
    }
  };

  // Neue Nachrichten: nach unten scrollen, solange man unten war
  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = async () => {
    if ((!text.trim() && !pendingDice && !image) || busy || data.archived) return;
    setBusy(true);
    try {
      const input = { body: text, characterId: asCharacter || null, dice: pendingDice, replyToId: replyTo?.id ?? null, image };
      const r = isGroup ? await api.sendGroupChat(target.id, input) : await api.sendChat(storyId, target.id, input);
      merge([r.message]);
      setText('');
      setReplyTo(null);
      setImage(null);
      clearDice();
      stick.current = true;
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const saveEdit = async () => {
    if (!editing?.body.trim()) return;
    try {
      merge([(await api.editChat(editing.id, editing.body.trim())).message]);
      setEditing(null);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const react = async (id: string, emoji: string) => {
    setPicker(null);
    try {
      merge([(await api.reactChat(id, emoji)).message]);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setImage(await resizeImage(file, 1600));
    } catch {
      toast.error(t('sheet.imageError'));
    }
  };
  const jumpTo = (id: string) => {
    const el = document.getElementById(`chat-msg-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.classList.add('ring-2', 'ring-amber-500');
    window.setTimeout(() => el?.classList.remove('ring-2', 'ring-amber-500'), 1500);
  };
  // @Namen fett hervorheben (nur echte Mitglieder)
  const withMentions = (body: string) => {
    if (!isGroup) return body;
    const names = findMentions(body, [...memberNames, user?.username ?? '']);
    return names.length ? body.replace(new RegExp(`(^|[^\\p{L}\\p{N}_])@(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}_])`, 'giu'), '$1**@$2**') : body;
  };

  const remove = async (id: string) => {
    if (!window.confirm(t('chat.confirmDelete'))) return;
    try {
      merge([(await api.deleteChat(id)).message]);
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };

  const time = (iso: string) => {
    const d = new Date(iso);
    const today = new Date().toDateString() === d.toDateString();
    return d.toLocaleString(i18n.language, today ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="flex h-full flex-col">
      <div
        ref={listRef}
        className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        aria-live="polite"
      >
        {!messages ? (
          <div className="flex justify-center p-6">
            <Spinner />
          </div>
        ) : messages.length === 0 ? (
          <p className="p-6 text-center italic text-parchment-700 dark:text-parchment-400">{isGroup ? t('chat.group.start') : t('chat.startWith', { name: partnerName })}</p>
        ) : (
          <>
          {hasMore && (
            <div className="flex justify-center">
              <button type="button" className="btn-ghost text-xs" onClick={() => void loadOlder()} disabled={loadingOlder} data-testid="chat-older">
                {loadingOlder ? <Spinner /> : t('chat.loadOlder')}
              </button>
            </div>
          )}
          {messages.map((m) => {
            const mine = m.senderId === user?.id;
            // „als Charakter“ geschrieben → immer das Charakterbild, sonst nach der Regel oben
            const portrait = (m.characterId ? portraits[m.characterId] : undefined) ?? (m.characterName ? null : pic(m.senderId));
            const who = m.characterName || (mine ? t('chat.you') : isGroup ? m.senderName : partnerName);
            const mentionsMe = isGroup && !mine && !!user && findMentions(m.body, [user.username]).length > 0;
            return (
              <div key={m.id} className={`group flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                <Avatar src={portrait} name={who} className="h-8 w-8 text-sm" />
                <div className={`flex max-w-[80%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <div id={`chat-msg-${m.id}`} className={`max-w-full rounded-2xl px-3 py-2 transition ${mentionsMe ? 'ring-2 ring-amber-400' : ''} ${mine ? 'rounded-br-sm bg-parchment-800 text-parchment-50 dark:bg-parchment-300 dark:text-night-900' : 'rounded-bl-sm bg-parchment-200 text-ink dark:bg-night-700 dark:text-parchment-100'}`}>
                  {isGroup && !mine ? (
                    <p className="text-xs font-bold opacity-80">{m.characterName ? t('chat.characterOf', { name: m.characterName, user: m.senderName }) : m.senderName}</p>
                  ) : (
                    m.characterName && <p className="text-xs font-bold opacity-80">{t('chat.asCharacterLabel', { name: m.characterName })}</p>
                  )}
                  {m.replyTo && !m.deleted && (
                    <button type="button" onClick={() => jumpTo(m.replyTo!.id)} className="mb-1 block w-full rounded-md border-l-4 border-current/40 bg-black/10 px-2 py-1 text-left text-xs opacity-90 dark:bg-white/10">
                      <span className="font-bold">{m.replyTo.characterName || m.replyTo.senderName}</span>
                      <span className="line-clamp-2">{m.replyTo.deleted ? t('chat.deleted') : m.replyTo.body || (m.replyTo.hasImage ? `📷 ${t('chat.image')}` : '')}</span>
                    </button>
                  )}
                  {m.imageUrl && !m.deleted && (
                    <a href={m.imageUrl} target="_blank" rel="noreferrer" className="mb-1 block" title={t('chat.openImage')}>
                      <img src={m.imageUrl} alt={t('chat.image')} loading="lazy" className="max-h-64 rounded-lg object-contain" />
                    </a>
                  )}
                  {m.deleted ? (
                    <p className="italic opacity-70">{t('chat.deleted')}</p>
                  ) : editing?.id === m.id ? (
                    <div className="space-y-1">
                      <textarea
                        className="input min-h-[3rem] !text-ink"
                        value={editing.body}
                        maxLength={4000}
                        autoFocus
                        onChange={(e) => setEditing({ id: m.id, body: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) (e.preventDefault(), void saveEdit());
                          if (e.key === 'Escape') (e.stopPropagation(), setEditing(null));
                        }}
                        aria-label={t('chat.edit')}
                      />
                      <div className="flex justify-end gap-1">
                        <button type="button" className="btn-icon !p-1" onClick={() => setEditing(null)} aria-label={t('common.cancel')}>
                          <X className="h-4 w-4" />
                        </button>
                        <button type="button" className="btn-icon !p-1" onClick={saveEdit} aria-label={t('common.save')}>
                          <Check className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ) : m.kind === 'dice' && m.dice ? (
                    <div>
                      <p className="flex items-center gap-1.5 text-sm">
                        <Dices className="h-4 w-4" />
                        {m.dice.expression}
                        {m.dice.dice.length === 0 && ` (${t('rolls.manual')})`}
                      </p>
                      <p className="font-display text-2xl font-bold tabular-nums">{m.dice.total}</p>
                      {m.dice.dice.length > 0 && (m.dice.dice.length > 1 || m.dice.modifier !== 0 || m.dice.dice.some((d) => d.dropped !== undefined)) && (
                      <p className="text-xs opacity-80">
                        {m.dice.dice.map((d, i) => (
                          <span key={i} className="mr-1.5">
                            {d.value}
                            {d.dropped !== undefined && <s className="ml-0.5 opacity-60">{d.dropped}</s>}
                          </span>
                        ))}
                        {m.dice.modifier ? (m.dice.modifier > 0 ? `+${m.dice.modifier}` : `−${Math.abs(m.dice.modifier)}`) : ''}
                      </p>
                      )}
                    </div>
                  ) : m.body ? (
                    <Markdown links className={`!space-y-1 break-words text-[15px] [&_a]:!text-inherit ${mine ? '[&_.wiki-link]:!text-inherit' : ''}`}>
                      {withMentions(m.body)}
                    </Markdown>
                  ) : null}
                  <p className="mt-0.5 text-right text-[0.65rem] opacity-70">
                    {m.edited && !m.deleted && `${t('chat.edited')} · `}
                    {time(m.createdAt)}
                    {mine && !isGroup && m.read && ' · ✓✓'}
                  </p>
                </div>
                {m.reactions.length > 0 && (
                  <div className="-mt-1 flex flex-wrap gap-1 px-1">
                    {m.reactions.map((r) => (
                      <button
                        key={r.emoji}
                        type="button"
                        disabled={data.archived}
                        onClick={() => react(m.id, r.emoji)}
                        title={r.users.join(', ')}
                        aria-label={`${r.emoji} ${r.users.join(', ')}`}
                        aria-pressed={r.mine}
                        className={`rounded-full border px-1.5 text-xs shadow-sm ${r.mine ? 'border-amber-500 bg-amber-100 dark:bg-amber-900/60' : 'border-parchment-400 bg-white dark:border-night-700 dark:bg-night-800'}`}
                      >
                        {r.emoji} {r.users.length > 1 && <span className="tabular-nums">{r.users.length}</span>}
                      </button>
                    ))}
                  </div>
                )}
                {picker === m.id && (
                  <div className="z-10 mt-1 flex gap-0.5 rounded-full border border-parchment-400 bg-white px-1.5 py-0.5 shadow dark:border-night-700 dark:bg-night-800" role="group" aria-label={t('chat.react')}>
                    {CHAT_REACTIONS.map((e) => (
                      <button key={e} type="button" className="rounded-full px-1 text-lg hover:bg-parchment-200 dark:hover:bg-night-700" onClick={() => react(m.id, e)} aria-label={e}>
                        {e}
                      </button>
                    ))}
                  </div>
                )}
                </div>
                {!m.deleted && !data.archived && editing?.id !== m.id && (
                  <div className="grid shrink-0 grid-cols-2 content-end opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                    <button type="button" className="btn-icon !p-1" onClick={() => (setReplyTo(m), inputRef.current?.focus())} aria-label={t('chat.reply')} title={t('chat.reply')}>
                      <Reply className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" className="btn-icon !p-1" onClick={() => setPicker((p) => (p === m.id ? null : m.id))} aria-label={t('chat.react')} title={t('chat.react')} aria-expanded={picker === m.id}>
                      <SmilePlus className="h-3.5 w-3.5" />
                    </button>
                    {mine && m.kind === 'text' && (
                      <button type="button" className="btn-icon !p-1" onClick={() => setEditing({ id: m.id, body: m.body })} aria-label={t('chat.edit')} title={t('chat.edit')}>
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {mine && (
                      <button type="button" className="btn-icon !p-1 text-red-700 dark:text-red-400" onClick={() => remove(m.id)} aria-label={t('chat.delete')} title={t('chat.delete')}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          </>
        )}
      </div>

      {data.archived ? (
        <p className="border-t border-parchment-400/60 px-3 py-3 text-center text-sm italic dark:border-night-700">{t('chat.archived')}</p>
      ) : (
        <div className="space-y-2 border-t border-parchment-400/60 px-3 py-2.5 dark:border-night-700">
          {data.myCharacters.length > 0 && (
            <div className="flex items-center gap-2 text-sm">
              <label htmlFor="chat-as" className="text-parchment-700 dark:text-parchment-400">
                {t('chat.speakAs')}
              </label>
              <select id="chat-as" className="input !w-auto !py-1 text-sm" value={asCharacter} onChange={(e) => setAsCharacter(e.target.value)}>
                <option value="">{user?.username}</option>
                {data.myCharacters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {pendingDice && (
            <p className="flex items-center gap-2 rounded-md bg-amber-50 px-2 py-1 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <Dices className="h-4 w-4" />
              <span className="flex-1">{t('chat.diceAttached', { expression: pendingDice.expression, total: pendingDice.total })}</span>
              <button type="button" className="btn-icon !p-0.5" onClick={clearDice} aria-label={t('chat.removeDice')}>
                <X className="h-4 w-4" />
              </button>
            </p>
          )}
          {replyTo && (
            <p className="flex items-center gap-2 rounded-md bg-parchment-200/80 px-2 py-1 text-sm dark:bg-night-700">
              <Reply className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                {t('chat.replyingTo', { name: replyTo.characterName || replyTo.senderName })}: <span className="opacity-80">{replyTo.body || (replyTo.imageUrl ? `📷 ${t('chat.image')}` : '')}</span>
              </span>
              <button type="button" className="btn-icon !p-0.5" onClick={() => setReplyTo(null)} aria-label={t('chat.cancelReply')}>
                <X className="h-4 w-4" />
              </button>
            </p>
          )}
          {image && (
            <div className="relative inline-block">
              <img src={image} alt="" className="max-h-28 rounded-lg border border-parchment-400/60 dark:border-night-700" />
              <button type="button" className="btn-icon absolute right-1 top-1 !p-0.5 bg-white/80 dark:bg-night-900/80" onClick={() => setImage(null)} aria-label={t('chat.removeImage')}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {mentionOptions.length > 0 && (
            <div className="flex flex-wrap gap-1" role="listbox" aria-label={t('chat.mention')}>
              {mentionOptions.map((n) => (
                <button key={n} type="button" role="option" aria-selected={false} className="rounded-full border border-parchment-400 px-2 py-0.5 text-sm hover:bg-parchment-200 dark:border-night-700 dark:hover:bg-night-700" onClick={() => insertMention(n)}>
                  @{n}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2">
            <button type="button" className="btn-icon shrink-0" onClick={() => fileRef.current?.click()} aria-label={t('chat.attachImage')} title={t('chat.attachImage')}>
              <Paperclip className="h-4 w-4" />
            </button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onFile} aria-hidden="true" tabIndex={-1} />
            <textarea
              ref={inputRef}
              className="input min-h-[2.75rem] flex-1 resize-none"
              rows={Math.min(5, Math.max(1, text.split('\n').length))}
              value={text}
              maxLength={4000}
              placeholder={pendingDice ? t('chat.diceComment') : t('chat.placeholder', { name: partnerName })}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (mentionOptions.length === 1) insertMention(mentionOptions[0]);
                  else void send();
                }
                if (e.key === 'Escape' && replyTo) (e.stopPropagation(), setReplyTo(null));
              }}
              aria-label={t('chat.placeholder', { name: partnerName })}
            />
            <button type="button" className="btn-primary !px-3" onClick={send} disabled={busy || (!text.trim() && !pendingDice && !image)} aria-label={t('chat.send')} title={t('chat.send')}>
              {busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
