import type { startAuthentication, startRegistration } from '@simplewebauthn/browser';
type PublicKeyCredentialCreationOptionsJSON = Parameters<typeof startRegistration>[0]['optionsJSON'];
type PublicKeyCredentialRequestOptionsJSON = Parameters<typeof startAuthentication>[0]['optionsJSON'];
import type { RsvpStatus, SeriesDto, EncounterSuggestion, RandomDifficulty, Terrain, Ambience, PlayEffect, SoundDto, SoundKind, RollCandidateDto, RollRequestDto, RollRequestInput, FactionDto, ClockDto, ClockInput, SessionPlanDto,
  PlanCombatStartDto,
  SightDto,
  TrashItemDto,
  TrashKind,
  PrepCheckDto,
  Advancement,
  StoryLevelDto,
  CharacterEffectsDto,
  EffectInput,
  TurnPlan,
  GameNightDto,
  GameNightPrepareDto,
  GameNightStartInput, ChronicleEntryDto, MapLink, MapPlan,
  MapStroke, MapStrokeDto, MapTemplateEdit, DoorKeyDto, DoorLockUpdate, DoorLockViewDto, DoorUnlockInput, DoorUnlockResult, OwnThing, OwnThingDto, RoomTemplate, RoomTemplateDto, MapLight, LootInput, DisplaySettingsDto, DisplayState, MapBoardViewDto, QuestBoardDto, QuestOfferInput, QuestDto, QuestInput, MapToken, RemoteBackupDto, RemoteBackupSettingsInput, AuthSessionDto, ChangelogEntryDto, ServerStatusDto, NpcDto, NpcInput, SessionRecapDto, SessionRecapSessionDto, StoryMapDto, CalendarConfig, CalendarDto, CalendarEventInput, GameDate, CharacterVersionDto, SheetPatch, CombatLogDto, PasskeyDto, TotpSetupDto, PartyRestDto, PartyStateDto, ShopsStateDto, TravelStateDto, CalendarFeedDto, JourneyInput, JourneyDay, ShopInput, ShopItemInput, ShopBuyInput, ShopSellInput, PartyCoinsInput, PartyItemInput, HandoutDto, HandoutInput, MapLetter, LetterAdminDto, LetterDto, LetterInput, MapLetterViewDto, CombatEventInput, CombatNotice, AutoBackupSettings, BackupFileDto, PollAnswer, PollDto, PollInput, DiceRollDto, DiceStatsDto, DiceStatsRange, DmScreenDto, ServerRollInput, CharacterNoteDto, CharacterNoteInput, ChatMessageDto, ChatGroupInput, ChatMessageInput, ChatStoryDto } from '@zauberbuch/shared';
import type {
  MapContainerDto,
  PlanResize,
  ContainerSaveInput,
  ContainerTakeInput,
  SourceDto,
  SourceInput,
  WikiEntryDto,
  WikiEntryInput,
  DmNoteDto,
  DmNoteInput,
  DmNoteShareInput,
  DmNoteVersionDto,
  AddMonsterInput,
  StartFoesResult,
  CatalogItemDto,
  CatalogItemInput,
  CharacterItemsDto,
  ItemCharacterRef,
  ItemStoryDto,
  MagicItemDto,
  MagicItemInput,
  CharacterSettingsDto,
  CharacterSettingsInput,
  BestiaryEntryDto,
  BestiaryEntryInput,
  MonsterTemplateDto,
  EncounterTemplateDto,
  RelationDto,
  SearchHitDto,
  SetupStatusDto,
  RelationGraphDto,
  MonsterTemplateInput,
  NotificationDto,
  CombatantUpdate,
  EncounterDto,
  EncounterSummaryDto,
  AppConfigDto,
  BoardCommentDto,
  BoardImportResult,
  BoardPostDto,
  BoardPostsPage,
  BoardUnreadDto,
  DeletedBoardPostDto,
  PostInput,
  StoryDto,
  StoryInput,
  StoryRole,
  StoryUpdate,
  CharacterDto,
  CharacterImportPreview,
  CharacterImportResult,
  CharacterSheet,
  CharacterSummaryDto,
  ImportPreviewResult,
  ImportResult,
  Locale,
  PaginatedSpells,
  Role,
  SpellDto,
  SpellbookOwnerDto,
  UserImportPreview,
  UserImportResult,
  SpellInput,
  UserDto,
} from '@zauberbuch/shared';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-Requested-With'] = 'zauberbuch';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'network', 'Network error');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(res.status, e?.code ?? 'unknown', e?.message ?? res.statusText, e?.details);
  }
  return data as T;
}

/** Lang laufende Aufgabe (Sicherung): Antwortet der Server mit { job }, so lange nachfragen, bis das Ergebnis da ist */
async function finished<T extends object>(first: Promise<T | { job: string }>): Promise<T> {
  let r = await first;
  while ('job' in r) {
    const { job } = r;
    // beim Einspielen kann der Server kurz nicht antworten: weiter fragen, die Aufgabe läuft dort weiter
    r = await request<T | { job: string }>('GET', `/api/backup/jobs/${job}`).catch(async (err: ApiError) => {
      if (err.status !== 0 && (err.status < 500 || err.code === 'backup_failed')) throw err;
      await new Promise((done) => window.setTimeout(done, 3000));
      return { job };
    });
  }
  return r;
}

export interface BackupSummary {
  appVersion: string | null;
  exportedAt: string | null;
  counts: Record<string, number>;
}

/** in Stücken, damit auch große Dateien durch jeden Reverse Proxy passen */
const UPLOAD_CHUNK = 8 * 1024 * 1024;

/** Sicherungsdatei hochladen; liefert die Kennung zum Prüfen und Einspielen */
export async function uploadBackup(file: File, onProgress: (percent: number) => void): Promise<string> {
  const { id } = await request<{ id: string }>('POST', '/api/backup/uploads');
  for (let offset = 0; offset < file.size; offset += UPLOAD_CHUNK) {
    onProgress(Math.floor((offset / file.size) * 100));
    const res = await fetch(`/api/backup/uploads/${id}?offset=${offset}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Requested-With': 'zauberbuch', Accept: 'application/json' },
      credentials: 'same-origin',
      body: file.slice(offset, offset + UPLOAD_CHUNK),
    }).catch(() => {
      throw new ApiError(0, 'network', 'Network error');
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ApiError(res.status, data?.error?.code ?? 'unknown', data?.error?.message ?? res.statusText);
    }
  }
  onProgress(100);
  return id;
}

export interface CombatLogRollDto {
  id: string;
  user: string;
  characterName: string;
  label: string;
  expression: string;
  total: number;
  visibility: 'public' | 'dm';
  createdAt: string;
}

export interface MailSettingsDto {
  settings: { host: string; port: number; secure: boolean; user: string; from: string; appUrl: string; hasPassword: boolean };
  source: 'admin' | 'env' | 'none';
  env: { host: string; port: number; secure: boolean; user: string; from: string; appUrl: string };
  enabled: boolean;
}

export interface SpellNameDto {
  slug: string;
  level: number;
  concentration: boolean;
  ritual: boolean;
  de: string | null;
  en: string | null;
}

/** Audiodatei hochladen (Rohdaten, nicht JSON) */
export async function uploadSound(storyId: string, file: File, kind: SoundKind = 'music'): Promise<{ sound: SoundDto }> {
  const res = await fetch(`/api/sounds/stories/${storyId}?name=${encodeURIComponent(file.name.replace(/\.[^.]+$/, '').slice(0, 80))}&kind=${kind}`, {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'audio/mpeg', 'X-Requested-With': 'zauberbuch', Accept: 'application/json' },
    credentials: 'same-origin',
    body: file,
  }).catch(() => {
    throw new ApiError(0, 'network', 'Network error');
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'unknown', data?.error?.message ?? res.statusText);
  return data as { sound: SoundDto };
}

/** Speichern beim Verlassen der Seite (keepalive überlebt das Schließen des Tabs) */
export function saveCharacterKeepalive(id: string, patch: SheetPatch) {
  return fetch(`/api/characters/${id}`, {
    method: 'PUT',
    keepalive: true,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'zauberbuch' },
    body: JSON.stringify(patch),
  }).catch(() => undefined);
}

export interface AdminUserDto extends UserDto {
  favoriteCount: number;
}

/** Geschichte aus Sicht des Benutzers (Umschalter, Assistent): Rolle, Auswahllisten und erlaubte Quellen */
export interface MyStoryDto {
  id: string;
  name: string;
  role: StoryRole | null;
  languages: string[];
  tools: string[];
  gods: string[];
  /** null = alle Quellen */
  sources: string[] | null;
  advancement: Advancement;
}

/** ?a=1&b=2 aus gesetzten Werten (leer → '') */
function query(params: Record<string, string | undefined>): string {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return q ? `?${q}` : '';
}

export const api = {
  config: () => request<AppConfigDto>('GET', '/api/config'),

  me: () => request<{ user: UserDto | null }>('GET', '/api/auth/me'),
  login: (identifier: string, password: string) => request<{ user?: UserDto; twoFactor?: boolean; ticket?: string }>('POST', '/api/auth/login', { identifier, password }),
  loginSecondFactor: (ticket: string, code: string) => request<{ user: UserDto }>('POST', '/api/auth/login/2fa', { ticket, code }),
  twoFactorStatus: () => request<{ enabled: boolean; recoveryCodesLeft: number }>('GET', '/api/auth/2fa'),
  twoFactorSetup: () => request<TotpSetupDto>('POST', '/api/auth/2fa/setup'),
  twoFactorEnable: (code: string) => request<{ user: UserDto; recoveryCodes: string[] }>('POST', '/api/auth/2fa/enable', { code }),
  twoFactorDisable: (currentPassword: string, code: string) => request<{ user: UserDto }>('POST', '/api/auth/2fa/disable', { currentPassword, code }),
  twoFactorRecoveryCodes: (currentPassword: string) => request<{ recoveryCodes: string[] }>('POST', '/api/auth/2fa/recovery-codes', { currentPassword }),
  logout: () => request<void>('POST', '/api/auth/logout'),
  updateMe: (language: Locale) => request<{ user: UserDto }>('PATCH', '/api/auth/me', { language }),
  serverStatus: () => request<{ status: ServerStatusDto }>('GET', '/api/admin/status'),
  changelog: () => request<{ entries: ChangelogEntryDto[] }>('GET', '/api/admin/status/changelog'),
  authSessions: () => request<{ sessions: AuthSessionDto[] }>('GET', '/api/auth/sessions'),
  revokeSession: (id: string) => request<void>('DELETE', `/api/auth/sessions/${id}`),
  revokeSessionLink: (token: string) => request<{ ended: boolean }>('POST', '/api/auth/sessions/revoke-link', { token }),
  revokeOtherSessions: () => request<{ ended: number }>('POST', '/api/auth/sessions/revoke-others'),
  passkeys: () => request<{ passkeys: PasskeyDto[] }>('GET', '/api/passkeys'),
  passkeyRegisterOptions: () => request<PublicKeyCredentialCreationOptionsJSON>('POST', '/api/passkeys/register/options'),
  passkeyRegister: (response: unknown, name: string) => request<{ passkey: PasskeyDto }>('POST', '/api/passkeys/register', { response, name }),
  passkeyRename: (id: string, name: string) => request<{ passkey: PasskeyDto }>('PATCH', `/api/passkeys/${encodeURIComponent(id)}`, { name }),
  passkeyDelete: (id: string) => request<void>('DELETE', `/api/passkeys/${encodeURIComponent(id)}`),
  passkeyLoginOptions: () => request<{ options: PublicKeyCredentialRequestOptionsJSON; flowId: string }>('POST', '/api/passkeys/login/options'),
  passkeyLogin: (flowId: string, response: unknown) => request<{ user: UserDto }>('POST', '/api/passkeys/login', { flowId, response }),
  mailSettings: () => request<MailSettingsDto>('GET', '/api/mail-settings'),
  saveMailSettings: (input: { host: string; port: number; secure: boolean; user: string; pass?: string; from: string; appUrl: string }) => request<MailSettingsDto>('PUT', '/api/mail-settings', input),
  testMail: (to?: string) => request<{ sent: string }>('POST', '/api/mail-settings/test', to ? { to } : {}),
  setInspiration: (id: string, inspiration: boolean, reason = '') => request<{ character: CharacterDto }>('PUT', `/api/characters/${id}/inspiration`, { inspiration, reason }),
  characterVersions: (id: string) => request<{ versions: CharacterVersionDto[] }>('GET', `/api/characters/${id}/versions`),
  characterVersion: (id: string, versionId: string) => request<{ version: CharacterVersionDto; data: CharacterSheet }>('GET', `/api/characters/${id}/versions/${versionId}`),
  saveCharacterVersion: (id: string, label: string) => request<{ version: CharacterVersionDto }>('POST', `/api/characters/${id}/versions`, { label }),
  restoreCharacterVersion: (id: string, versionId: string) => request<{ character: CharacterDto }>('POST', `/api/characters/${id}/versions/${versionId}/restore`),
  deleteCharacterVersion: (id: string, versionId: string) => request<void>('DELETE', `/api/characters/${id}/versions/${versionId}`),
  forgotPassword: (identifier: string) => request<void>('POST', '/api/auth/forgot', { identifier }),
  resetPassword: (token: string, password: string) => request<{ user?: UserDto } | undefined>('POST', '/api/auth/reset', { token, password }),
  resetInfo: (token: string) => request<{ kind: 'reset' | 'invite'; username: string }>('GET', `/api/auth/reset-info?token=${encodeURIComponent(token)}`),
  changeEmail: (email: string, currentPassword: string) => request<{ user: UserDto }>('PUT', '/api/auth/me/email', { email, currentPassword }),
  changePassword: (currentPassword: string, newPassword: string) => request<{ user: UserDto }>('POST', '/api/auth/password', { currentPassword, newPassword }),

  spells: (params: URLSearchParams, signal?: AbortSignal) => request<PaginatedSpells>('GET', `/api/spells?${params.toString()}`, undefined, signal),
  spell: (slug: string, signal?: AbortSignal) => request<{ spell: SpellDto }>('GET', `/api/spells/${encodeURIComponent(slug)}`, undefined, signal),
  sources: () => request<{ sources: string[] }>('GET', '/api/spells/sources'),
  createSpell: (input: SpellInput) => request<{ spell: SpellDto }>('POST', '/api/spells', input),
  updateSpell: (id: string, input: SpellInput) => request<{ spell: SpellDto }>('PUT', `/api/spells/${id}`, input),
  duplicateSpell: (id: string) => request<{ spell: SpellDto }>('POST', `/api/spells/${id}/duplicate`),
  deleteSpell: (id: string) => request<void>('DELETE', `/api/spells/${id}`),
  importPreview: (spells: unknown[]) => request<ImportPreviewResult>('POST', '/api/spells/import/preview', { spells }),
  importSpells: (spells: unknown[], mode: 'skip' | 'overwrite') => request<ImportResult>('POST', '/api/spells/import', { spells, mode }),

  favorites: () => request<{ spellIds: string[] }>('GET', '/api/favorites'),
  addFavorite: (spellId: string) => request<unknown>('POST', '/api/favorites', { spellId }),
  removeFavorite: (spellId: string) => request<void>('DELETE', `/api/favorites/${encodeURIComponent(spellId)}`),

  users: () => request<{ users: AdminUserDto[] }>('GET', '/api/users'),
  createUser: (data: { username: string; email: string; password?: string; role: Role; canEditSpells?: boolean; invite?: boolean }) => request<{ user: AdminUserDto; inviteSent?: boolean; inviteError?: string }>('POST', '/api/users', data),
  resendInvite: (id: string) => request<void>('POST', `/api/users/${id}/invite`),
  updateUser: (id: string, data: { role?: Role; password?: string; canEditSpells?: boolean; resetTwoFactor?: true }) => request<{ user: UserDto }>('PATCH', `/api/users/${id}`, data),
  deleteUser: (id: string) => request<void>('DELETE', `/api/users/${id}`),
  userImportPreview: (users: unknown[], mode: 'skip' | 'update', defaultPassword: string | null) => request<UserImportPreview>('POST', '/api/users/import/preview', { users, mode, defaultPassword }),
  importUsers: (users: unknown[], mode: 'skip' | 'update', defaultPassword: string | null) => request<UserImportResult>('POST', '/api/users/import', { users, mode, defaultPassword }),

  spellbooks: () => request<{ owners: SpellbookOwnerDto[] }>('GET', '/api/spellbooks'),

  spellNames: (storyId?: string | null) => request<{ spells: SpellNameDto[] }>('GET', `/api/spells/names${storyId ? `?story=${encodeURIComponent(storyId)}` : ''}`),

  characters: () => request<{ characters: CharacterSummaryDto[]; shared: CharacterSummaryDto[] }>('GET', '/api/characters'),
  characterSettings: (id: string) => request<{ settings: CharacterSettingsDto }>('GET', `/api/characters/${id}/settings`),
  chatUnread: () => request<{ total: number; byStory: Record<string, number> }>('GET', '/api/chat/unread'),
  chatStory: (storyId: string) => request<ChatStoryDto>('GET', `/api/chat/stories/${storyId}`),
  setAvatar: (avatar: string | null) => request<{ user: UserDto }>('PUT', '/api/auth/me/avatar', { avatar }),
  chatSpeakAs: (storyId: string, characterId: string | null) => request<{ speakAs: string | null }>('PUT', `/api/chat/stories/${storyId}/speak-as`, { characterId }),
  chatPortraits: (storyId: string) => request<{ portraits: Record<string, string> }>('GET', `/api/chat/stories/${storyId}/portraits`),
  chatMessages: (storyId: string, userId: string, since?: string, before?: string) =>
    request<{ messages: ChatMessageDto[]; serverTime: string; hasMore: boolean }>('GET', `/api/chat/stories/${storyId}/with/${userId}${query({ since, before })}`),
  sendChat: (storyId: string, userId: string, input: ChatMessageInput) => request<{ message: ChatMessageDto }>('POST', `/api/chat/stories/${storyId}/with/${userId}`, input),
  chatGroupMessages: (groupId: string, since?: string, before?: string) =>
    request<{ messages: ChatMessageDto[]; serverTime: string; hasMore: boolean }>('GET', `/api/chat/groups/${groupId}/messages${query({ since, before })}`),
  sendGroupChat: (groupId: string, input: ChatMessageInput) => request<{ message: ChatMessageDto }>('POST', `/api/chat/groups/${groupId}/messages`, input),
  createChatGroup: (storyId: string, input: ChatGroupInput) => request<{ group: { id: string } }>('POST', `/api/chat/stories/${storyId}/groups`, input),
  updateChatGroup: (id: string, input: ChatGroupInput) => request<{ group: { id: string } }>('PUT', `/api/chat/groups/${id}`, input),
  setChatGroupImage: (id: string, image: string | null) => request<{ imageUrl: string | null }>('PUT', `/api/chat/groups/${id}/image`, { image }),
  leaveChatGroup: (id: string) => request<void>('POST', `/api/chat/groups/${id}/leave`),
  deleteChatGroup: (id: string) => request<void>('DELETE', `/api/chat/groups/${id}`),
  reactChat: (id: string, emoji: string) => request<{ message: ChatMessageDto }>('POST', `/api/chat/messages/${id}/reactions`, { emoji }),
  editChat: (id: string, body: string) => request<{ message: ChatMessageDto }>('PUT', `/api/chat/messages/${id}`, { body }),
  deleteChat: (id: string) => request<{ message: ChatMessageDto }>('DELETE', `/api/chat/messages/${id}`),
  characterNotes: (id: string) => request<{ notes: CharacterNoteDto[]; canWrite: boolean }>('GET', `/api/characters/${id}/notes`),
  createCharacterNote: (id: string, input: CharacterNoteInput) => request<{ note: CharacterNoteDto }>('POST', `/api/characters/${id}/notes`, input),
  updateCharacterNote: (id: string, noteId: string, input: CharacterNoteInput & { base?: CharacterNoteInput }) => request<{ note: CharacterNoteDto }>('PUT', `/api/characters/${id}/notes/${noteId}`, input),
  deleteCharacterNote: (id: string, noteId: string) => request<void>('DELETE', `/api/characters/${id}/notes/${noteId}`),
  saveCharacterSettings: (id: string, input: CharacterSettingsInput) => request<{ settings: CharacterSettingsDto }>('PUT', `/api/characters/${id}/settings`, input),
  allCharacters: () => request<{ characters: CharacterSummaryDto[] }>('GET', '/api/characters/all'),
  character: (id: string) => request<{ character: CharacterDto }>('GET', `/api/characters/${id}`),
  createCharacter: (name?: string, storyId?: string | null) => request<{ character: CharacterDto }>('POST', '/api/characters', { name, storyId: storyId ?? null }),
  grantMilestone: (id: string, level: number | null) => request<{ character: CharacterDto }>('PUT', `/api/characters/${id}/milestone`, { level }),
  /** ganzen Bogen ersetzen (nur für neue Bögen und alte Offline-Stände) */
  saveCharacter: (id: string, data: CharacterSheet) => request<{ character: CharacterDto }>('PUT', `/api/characters/${id}`, { data }),
  /** eigene Änderungen speichern; der Server führt sie mit denen anderer zusammen */
  patchCharacter: (id: string, patch: SheetPatch) => request<{ character: CharacterDto }>('PUT', `/api/characters/${id}`, patch),
  duplicateCharacter: (id: string) => request<{ character: CharacterDto }>('POST', `/api/characters/${id}/duplicate`),
  deleteCharacter: (id: string) => request<void>('DELETE', `/api/characters/${id}`),
  characterImportPreview: (characters: unknown[], fallbackOwnerId: string | null) => request<CharacterImportPreview>('POST', '/api/characters/import/preview', { characters, fallbackOwnerId }),
  importCharacters: (characters: unknown[], fallbackOwnerId: string | null, duplicates: 'skip' | 'create') =>
    request<CharacterImportResult>('POST', '/api/characters/import', { characters, fallbackOwnerId, duplicates }),

  // Infotafel
  stories: (archived = false) => request<{ stories: StoryDto[] }>('GET', `/api/board/stories${archived ? '?archived=true' : ''}`),
  // Geschichten-Verwaltung (Admin/Moderator) und Geschichten-Ansicht
  manageStories: () => request<{ stories: StoryDto[] }>('GET', '/api/stories'),
  trash: () => request<{ items: TrashItemDto[] }>('GET', '/api/trash'),
  restoreTrash: (id: string, ownerId?: string) => request<{ kind: TrashKind; entityId: string; storyId: string | null }>('POST', `/api/trash/${id}/restore`, ownerId ? { ownerId } : {}),
  purgeTrash: (id: string) => request<void>('DELETE', `/api/trash/${id}`),
  storyUsers: () => request<{ users: { id: string; username: string; role: Role }[] }>('GET', '/api/stories/users'),
  createStory: (input: StoryInput) => request<{ story: StoryDto }>('POST', '/api/stories', input),
  updateStory: (id: string, input: StoryUpdate) => request<{ story: StoryDto }>('PATCH', `/api/stories/${id}`, input),
  storyLevels: (id: string) => request<{ characters: StoryLevelDto[] }>('GET', `/api/stories/${id}/levels`),
  storyLevelUp: (id: string, action: 'grant' | 'revoke') => request<{ characters: StoryLevelDto[]; changed: number }>('POST', `/api/stories/${id}/level-up`, { action }),
  deleteStory: (id: string) => request<void>('DELETE', `/api/stories/${id}`),
  myStories: () => request<{ stories: MyStoryDto[] }>('GET', '/api/stories/mine'),
  setActiveStory: (storyId: string | null) => request<{ user: UserDto }>('PUT', '/api/stories/active', { storyId }),
  markStoryRead: (id: string) => request<void>('POST', `/api/board/stories/${id}/read`),
  boardUnread: () => request<BoardUnreadDto>('GET', '/api/board/unread'),
  boardPosts: (storyId: string, params: URLSearchParams, signal?: AbortSignal) => request<BoardPostsPage>('GET', `/api/board/stories/${storyId}/posts?${params.toString()}`, undefined, signal),
  gameNight: (storyId: string) => request<{ night: GameNightDto | null; canManage: boolean }>('GET', `/api/game-nights/stories/${storyId}`),
  prepareGameNight: (storyId: string) => request<GameNightPrepareDto>('GET', `/api/game-nights/stories/${storyId}/prepare`),
  startGameNight: (storyId: string, input: GameNightStartInput) => request<{ night: GameNightDto; plan: SessionPlanDto | null }>('POST', `/api/game-nights/stories/${storyId}/start`, input),
  updateGameNight: (id: string, present: string[]) => request<{ night: GameNightDto }>('PUT', `/api/game-nights/${id}`, { present }),
  endGameNight: (id: string) => request<{ night: GameNightDto }>('POST', `/api/game-nights/${id}/end`),
  recapSessions: (storyId: string) => request<{ sessions: SessionRecapSessionDto[] }>('GET', `/api/board/stories/${storyId}/recap/sessions`),
  recap: (storyId: string, q: { nightId?: string; pollId?: string; from?: string; to?: string }) => request<{ recap: SessionRecapDto }>('GET', `/api/board/stories/${storyId}/recap?${new URLSearchParams(q as Record<string, string>)}`),
  createPost: (storyId: string, input: PostInput) => request<{ post: BoardPostDto }>('POST', `/api/board/stories/${storyId}/posts`, input),
  updatePost: (id: string, input: PostInput) => request<{ post: BoardPostDto }>('PATCH', `/api/board/posts/${id}`, input),
  reactPost: (id: string, value: -1 | 0 | 1) => request<{ post: BoardPostDto }>('PUT', `/api/board/posts/${id}/reaction`, { value }),
  pinPost: (id: string, pinned: boolean) => request<{ post: BoardPostDto }>('POST', `/api/board/posts/${id}/pin`, { pinned }),
  deletePost: (id: string) => request<void>('DELETE', `/api/board/posts/${id}`),
  deletedPosts: (storyId?: string) => request<{ posts: DeletedBoardPostDto[] }>('GET', `/api/board/deleted${storyId ? `?storyId=${storyId}` : ''}`),
  restorePost: (id: string) => request<{ post: BoardPostDto }>('POST', `/api/board/posts/${id}/restore`),
  purgePost: (id: string) => request<void>('DELETE', `/api/board/posts/${id}/permanent`),
  createComment: (postId: string, body: string) => request<{ comment: BoardCommentDto }>('POST', `/api/board/posts/${postId}/comments`, { body }),
  updateComment: (id: string, body: string) => request<{ comment: BoardCommentDto }>('PATCH', `/api/board/comments/${id}`, { body }),
  deleteComment: (id: string) => request<void>('DELETE', `/api/board/comments/${id}`),
  importBoard: (file: unknown) => request<BoardImportResult>('POST', '/api/board/import', file),

  // Kampfhilfe
  runningEncounters: (mapId: string) => request<{ encounters: { id: string; name: string }[] }>('GET', `/api/combat/maps/${mapId}/running`),
  startFoes: (mapId: string, input: { foeIds: string[]; encounterId: string | null }) => request<StartFoesResult>('POST', `/api/combat/maps/${mapId}/foes`, input),
  encounters: () => request<{ encounters: EncounterSummaryDto[] }>('GET', '/api/combat/encounters'),
  combatActive: () => request<{ count: number }>('GET', '/api/combat/active'),
  encounter: (id: string, signal?: AbortSignal) => request<{ encounter: EncounterDto }>('GET', `/api/combat/encounters/${id}`, undefined, signal),
  combatCandidates: (id: string) => request<{ characters: CharacterSummaryDto[] }>('GET', `/api/combat/encounters/${id}/candidates`),
  createEncounter: (storyId: string, name: string) => request<{ encounter: EncounterDto }>('POST', '/api/combat/encounters', { storyId, name }),
  updateEncounter: (id: string, data: { name?: string; round?: number; turnCombatantId?: string | null; ended?: boolean; mapId?: string | null }) =>
    request<{ encounter: EncounterDto }>('PATCH', `/api/combat/encounters/${id}`, data),
  deleteEncounter: (id: string) => request<void>('DELETE', `/api/combat/encounters/${id}`),
  /** alle verborgenen Teilnehmer aufdecken */
  revealAll: (id: string) => request<{ encounter: EncounterDto }>('POST', `/api/combat/encounters/${id}/reveal`),
  /** Figuren auf die Startplätze der Karte stellen */
  placeOnStarts: (id: string) => request<{ encounter: EncounterDto }>('POST', `/api/combat/encounters/${id}/place`),
  encounterTurn: (id: string, direction: 1 | -1) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('POST', `/api/combat/encounters/${id}/turn`, { direction }),
  /** geplantes Ereignis anlegen (ohne eventId) oder ändern */
  saveCombatEvent: (id: string, eventId: string | null, data: CombatEventInput) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>(eventId ? 'PUT' : 'POST', `/api/combat/encounters/${id}/events${eventId ? `/${eventId}` : ''}`, data),
  deleteCombatEvent: (id: string, eventId: string) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('DELETE', `/api/combat/encounters/${id}/events/${eventId}`),
  /** abhaken bzw. Monster des Ereignisses dazuholen */
  combatEvent: (id: string, eventId: string, what: 'done' | 'arrive') => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('POST', `/api/combat/encounters/${id}/events/${eventId}/${what}`),
  addCombatCharacters: (id: string, characterIds: string[]) => request<{ encounter: EncounterDto }>('POST', `/api/combat/encounters/${id}/characters`, { characterIds }),
  randomEncounter: (input: { storyId: string; terrain: Terrain; difficulty: RandomDifficulty; builtin: boolean; database: boolean; levels?: number[] }) => request<{ levels: number[]; poolSize: number; suggestions: EncounterSuggestion[] }>('POST', '/api/combat/random-encounter', input),
  encounterTemplates: () => request<{ templates: EncounterTemplateDto[] }>('GET', '/api/combat/templates'),
  saveEncounterTemplate: (encounterId: string, name: string) => request<{ template: EncounterTemplateDto }>('POST', `/api/combat/encounters/${encounterId}/template`, { name }),
  useEncounterTemplate: (encounterId: string, templateId: string) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('POST', `/api/combat/encounters/${encounterId}/template/${templateId}`, {}),
  deleteEncounterTemplate: (templateId: string) => request<void>('DELETE', `/api/combat/templates/${templateId}`),
  addMonster: (id: string, input: AddMonsterInput) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('POST', `/api/combat/encounters/${id}/monsters`, input),
  undoCombat: (id: string, undoId: string) => request<{ encounter: EncounterDto }>('POST', `/api/combat/encounters/${id}/undo/${undoId}`),
  updateCombatant: (id: string, data: CombatantUpdate) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('PATCH', `/api/combat/combatants/${id}`, data),
  rollInitiative: (id: string, which: 'missing' | 'all') => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('POST', `/api/combat/encounters/${id}/initiative`, { which }),
  awardXp: (id: string, awards: { characterId: string; xp: number }[], end: boolean) => request<{ encounter: EncounterDto }>('POST', `/api/combat/encounters/${id}/xp`, { awards, end }),
  combatLog: (id: string, opts: { before?: string; all?: boolean } = {}) =>
    request<{ entries: CombatLogDto[]; rolls: CombatLogRollDto[]; hasMore: boolean }>('GET', `/api/combat/encounters/${id}/log${query({ before: opts.before, all: opts.all ? '1' : undefined })}`),
  addCombatNote: (id: string, text: string) => request<{ ok: true }>('POST', `/api/combat/encounters/${id}/log`, { text }),
  deleteCombatLogEntry: (id: string, entryId: string) => request<void>('DELETE', `/api/combat/encounters/${id}/log/${entryId}`),
  publishCombatLog: (id: string, title: string, body: string) => request<{ postId: string }>('POST', `/api/combat/encounters/${id}/log/publish`, { title, body }),
  encounterLoot: (id: string, input: LootInput) => request<{ encounter: EncounterDto }>('POST', `/api/combat/encounters/${id}/loot`, input),
  questReward: (id: string, input: { loot: LootInput | null; xp: { characterId: string; xp: number }[] }) => request<{ quest: QuestDto }>('POST', `/api/quests/${id}/reward`, input),
  deathSave: (id: string, input: { action: 'roll'; own?: number } | { action: 'set'; successes: number; failures: number }) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('POST', `/api/combat/combatants/${id}/death-save`, input),
  setTurnPlan: (id: string, plan: TurnPlan | null) => request<{ encounter: EncounterDto }>('PUT', `/api/combat/combatants/${id}/plan`, { plan }),
  turnState: (id: string, input: { action?: boolean; bonus?: boolean; reaction?: boolean }) => request<{ encounter: EncounterDto }>('POST', `/api/combat/combatants/${id}/turn-state`, input),
  saveRequest: (encId: string, input: { ability: string; dc: number; label?: string; combatantIds: string[]; damage?: string; halfOnSuccess?: boolean; autoApply?: boolean; rollMonsters?: boolean }) => request<{ encounter: EncounterDto }>('POST', `/api/combat/encounters/${encId}/save-request`, input),
  rollSave: (encId: string, combatantId: string, total?: number) => request<{ encounter: EncounterDto }>('POST', `/api/combat/encounters/${encId}/save-request/roll`, { combatantId, total }),
  initiativeRequest: (encId: string) => request<{ encounter: EncounterDto; notices: CombatNotice[]; requested: number }>('POST', `/api/combat/encounters/${encId}/initiative-request`),
  /** how = selbst gewürfelter Wert, 'master' = Initiative des eigenen Charakters (Begleiter), sonst würfelt der Server */
  initiativeRoll: (combatantId: string, how?: number | 'master') => request<{ encounter: EncounterDto }>('POST', `/api/combat/combatants/${combatantId}/initiative-roll`, how === 'master' ? { withMaster: true } : { total: how }),
  combatCompanion: (heroId: string, rid: string, joined: boolean) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('PUT', `/api/combat/combatants/${heroId}/companions/${encodeURIComponent(rid)}`, { joined }),
  giveTargets: (characterId: string) => request<{ targets: { id: string; name: string; player: string }[] }>('GET', `/api/characters/${characterId}/give-targets`),
  giveItem: (characterId: string, input: { index: number; name: string; qty: number; toCharacterId: string; note?: string }) => request<{ character: CharacterDto; given: { item: string; qty: number; to: string } }>('POST', `/api/characters/${characterId}/give`, input),
  series: (storyId: string) => request<{ series: SeriesDto[]; canManage: boolean }>('GET', `/api/series/stories/${storyId}`),
  createSeries: (storyId: string, input: { title: string; startDate: string; time: string; intervalWeeks: number; location: string }) => request<{ series: SeriesDto }>('POST', `/api/series/stories/${storyId}`, input),
  updateSeries: (id: string, input: Partial<{ title: string; startDate: string; time: string; intervalWeeks: number; location: string; active: boolean }>) => request<{ series: SeriesDto }>('PUT', `/api/series/${id}`, input),
  deleteSeries: (id: string) => request<void>('DELETE', `/api/series/${id}`),
  seriesRsvp: (id: string, input: { date: string; status: RsvpStatus; note?: string }) => request<{ series: SeriesDto }>('POST', `/api/series/${id}/rsvp`, input),
  seriesSkip: (id: string, date: string, skipped: boolean) => request<{ series: SeriesDto }>('POST', `/api/series/${id}/skip`, { date, skipped }),
  rollRequest: (storyId: string) => request<{ request: RollRequestDto | null; candidates: RollCandidateDto[]; canManage: boolean }>('GET', `/api/roll-requests/stories/${storyId}`),
  rollRequestById: (id: string) => request<{ request: RollRequestDto; canManage: boolean }>('GET', `/api/roll-requests/${id}`),
  createRollRequest: (storyId: string, input: RollRequestInput) => request<{ request: RollRequestDto }>('POST', `/api/roll-requests/stories/${storyId}`, input),
  rollRequestRoll: (id: string, characterId: string, total?: number) => request<{ request: RollRequestDto; done: boolean }>('POST', `/api/roll-requests/${id}/roll`, { characterId, total }),
  closeRollRequest: (id: string) => request<{ request: RollRequestDto }>('DELETE', `/api/roll-requests/${id}`),
  applySave: (encId: string, input: { damage: number; halfOnSuccess: boolean }) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('POST', `/api/combat/encounters/${encId}/save-request/apply`, input),
  cancelSave: (encId: string) => request<{ encounter: EncounterDto }>('DELETE', `/api/combat/encounters/${encId}/save-request`),
  combatantHp: (id: string, delta: number) => request<{ encounter: EncounterDto; notices?: CombatNotice[] }>('POST', `/api/combat/combatants/${id}/hp`, { delta }),
  removeCombatant: (id: string) => request<{ encounter: EncounterDto }>('DELETE', `/api/combat/combatants/${id}`),

  // Monster-Datenbanken
  monsterTemplates: (storyId: string) => request<{ templates: MonsterTemplateDto[] }>('GET', `/api/bestiary/dm?storyId=${encodeURIComponent(storyId)}`),
  monsterTemplate: (storyId: string, id: string) => request<{ template: MonsterTemplateDto }>('GET', `/api/bestiary/dm/${id}?storyId=${encodeURIComponent(storyId)}`),
  createMonsterTemplate: (storyId: string, input: MonsterTemplateInput) => request<{ template: MonsterTemplateDto }>('POST', `/api/bestiary/dm?storyId=${encodeURIComponent(storyId)}`, input),
  updateMonsterTemplate: (storyId: string, id: string, input: MonsterTemplateInput) =>
    request<{ template: MonsterTemplateDto }>('PUT', `/api/bestiary/dm/${id}?storyId=${encodeURIComponent(storyId)}`, input),
  deleteMonsterTemplate: (storyId: string, id: string) => request<void>('DELETE', `/api/bestiary/dm/${id}?storyId=${encodeURIComponent(storyId)}`),
  bestiary: (storyId: string) => request<{ entries: BestiaryEntryDto[]; canWrite: boolean }>('GET', `/api/bestiary/stories/${storyId}`),
  createBestiaryEntry: (storyId: string, input: BestiaryEntryInput) => request<{ entry: BestiaryEntryDto }>('POST', `/api/bestiary/stories/${storyId}`, input),
  updateBestiaryEntry: (id: string, input: BestiaryEntryInput) => request<{ entry: BestiaryEntryDto }>('PUT', `/api/bestiary/entries/${id}`, input),
  deleteBestiaryEntry: (id: string) => request<void>('DELETE', `/api/bestiary/entries/${id}`),

  // Magische Gegenstände
  itemStories: () => request<{ stories: ItemStoryDto[] }>('GET', '/api/items/stories'),
  items: (storyId: string | null) => request<{ items: MagicItemDto[]; characters: ItemCharacterRef[] }>('GET', `/api/items${storyId ? `?storyId=${encodeURIComponent(storyId)}` : ''}`),
  createItem: (input: MagicItemInput) => request<{ item: MagicItemDto }>('POST', '/api/items', input),
  setItemHolders: (id: string, storyId: string, holderIds: string[]) => request<{ item: MagicItemDto }>('PUT', `/api/items/${id}/holders`, { storyId, holderIds }),
  revealItem: (id: string, storyId: string, revealed: boolean) => request<{ item: MagicItemDto }>('PUT', `/api/items/${id}/reveal`, { storyId, revealed }),
  updateItem: (id: string, input: MagicItemInput) => request<{ item: MagicItemDto }>('PUT', `/api/items/${id}`, input),
  sourceList: () => request<{ sources: SourceDto[] }>('GET', '/api/sources'),
  createSource: (input: SourceInput) => request<{ source: SourceDto }>('POST', '/api/sources', input),
  updateSource: (id: string, input: SourceInput) => request<{ source: SourceDto }>('PUT', `/api/sources/${id}`, input),
  deleteSource: (id: string) => request<void>('DELETE', `/api/sources/${id}`),
  pushKey: () => request<{ publicKey: string | null; devices: number }>('GET', '/api/push/key'),
  pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) => request<{ ok: true }>('POST', '/api/push/subscribe', sub),
  pushUnsubscribe: (endpoint: string) => request<void>('POST', '/api/push/unsubscribe', { endpoint }),
  pushTest: () => request<{ sent: number }>('POST', '/api/push/test'),
  polls: (storyId: string) => request<{ polls: PollDto[]; canManage: boolean }>('GET', `/api/polls/stories/${storyId}`),
  createPoll: (storyId: string, input: PollInput) => request<{ poll: PollDto }>('POST', `/api/polls/stories/${storyId}`, input),
  votePoll: (id: string, votes: Record<string, PollAnswer | null>) => request<{ poll: PollDto }>('PUT', `/api/polls/${id}/votes`, { votes }),
  decidePoll: (id: string, optionId: string) => request<{ poll: PollDto }>('POST', `/api/polls/${id}/decide`, { optionId }),
  pollStatus: (id: string, status: 'open' | 'cancelled') => request<{ poll: PollDto }>('POST', `/api/polls/${id}/status`, { status }),
  deletePoll: (id: string) => request<void>('DELETE', `/api/polls/${id}`),
  serverRoll: (storyId: string, input: ServerRollInput) => request<{ roll: DiceRollDto }>('POST', `/api/dice/stories/${storyId}`, input),
  diceStats: (storyId: string, range: DiceStatsRange) => request<DiceStatsDto>('GET', `/api/dice/stories/${storyId}/stats?range=${range}`),
  dmScreen: (storyId: string) => request<DmScreenDto>('GET', `/api/dm-screen/stories/${storyId}`),
  diceLog: (storyId: string) => request<{ rolls: DiceRollDto[]; isDm: boolean }>('GET', `/api/dice/stories/${storyId}`),
  remoteBackup: () => request<RemoteBackupDto>('GET', '/api/backup/remote'),
  saveRemoteBackup: (input: RemoteBackupSettingsInput) => request<RemoteBackupDto>('PUT', '/api/backup/remote', input),
  testRemoteBackup: (input: RemoteBackupSettingsInput) => request<{ ok: true }>('POST', '/api/backup/remote/test', input),
  runRemoteBackup: () => request<RemoteBackupDto>('POST', '/api/backup/remote/run'),
  autoBackups: () => request<{ settings: AutoBackupSettings; files: BackupFileDto[]; directory: string }>('GET', '/api/backup/auto'),
  saveAutoBackupSettings: (settings: AutoBackupSettings) => request<{ settings: AutoBackupSettings; files: BackupFileDto[] }>('PUT', '/api/backup/auto/settings', settings),
  runBackup: () => finished(request<{ file: BackupFileDto; files: BackupFileDto[] }>('POST', '/api/backup/auto/run')),
  deleteBackupFile: (name: string) => request<{ files: BackupFileDto[] }>('DELETE', `/api/backup/files/${encodeURIComponent(name)}`),
  restoreBackupFile: (name: string) => finished(request<{ counts: Record<string, number>; safetyCopy: string; files: BackupFileDto[] }>('POST', `/api/backup/files/${encodeURIComponent(name)}/restore`, { confirm: true })),
  checkUploadedBackup: (id: string) => finished(request<BackupSummary>('POST', `/api/backup/uploads/${id}/check`)),
  restoreUploadedBackup: (id: string) => finished(request<{ counts: Record<string, number>; ignored: string[]; safetyCopy: string }>('POST', `/api/backup/uploads/${id}/restore`, { confirm: true })),
  deleteUploadedBackup: (id: string) => request<void>('DELETE', `/api/backup/uploads/${id}`),
  wiki: () => request<{ entries: WikiEntryDto[] }>('GET', '/api/wiki'),
  createWiki: (input: WikiEntryInput) => request<{ entry: WikiEntryDto }>('POST', '/api/wiki', input),
  updateWiki: (id: string, input: WikiEntryInput) => request<{ entry: WikiEntryDto }>('PUT', `/api/wiki/${id}`, input),
  deleteWiki: (id: string) => request<void>('DELETE', `/api/wiki/${id}`),
  dmNotes: (storyId: string) => request<{ notes: DmNoteDto[] }>('GET', `/api/dm-notes/stories/${storyId}`),
  createDmNote: (storyId: string, input: DmNoteInput) => request<{ note: DmNoteDto }>('POST', `/api/dm-notes/stories/${storyId}`, input),
  updateDmNote: (id: string, input: DmNoteInput) => request<{ note: DmNoteDto }>('PUT', `/api/dm-notes/${id}`, input),
  deleteDmNote: (id: string) => request<void>('DELETE', `/api/dm-notes/${id}`),
  orderDmNotes: (storyId: string, ids: string[], parentId?: string | null) => request<{ notes: DmNoteDto[] }>('PUT', `/api/dm-notes/stories/${storyId}/order`, { ids, parentId }),
  patchDmNote: (id: string, input: { status?: DmNoteDto['status']; pinned?: boolean; body?: string }) => request<{ note: DmNoteDto }>('PATCH', `/api/dm-notes/${id}`, input),
  dmNoteVersions: (id: string) => request<{ versions: DmNoteVersionDto[] }>('GET', `/api/dm-notes/${id}/versions`),
  restoreDmNoteVersion: (id: string, versionId: string) => request<{ note: DmNoteDto }>('POST', `/api/dm-notes/${id}/versions/${versionId}/restore`),
  quests: (storyId: string) =>
    request<{ quests: QuestDto[]; boards: QuestBoardDto[]; canManage: boolean; npcs: { id: string; name: string }[]; characters: { id: string; name: string }[]; today: { year: number; month: number; day: number } | null }>('GET', `/api/quests/stories/${storyId}`),
  factions: (storyId: string) => request<{ factions: FactionDto[]; canManage: boolean }>('GET', `/api/story-tools/stories/${storyId}/factions`),
  createFaction: (storyId: string, input: { name: string; description?: string; reputation?: number; public?: boolean }) => request<{ faction: FactionDto }>('POST', `/api/story-tools/stories/${storyId}/factions`, input),
  updateFaction: (id: string, input: Partial<{ name: string; description: string; reputation: number; public: boolean }>) => request<{ faction: FactionDto }>('PUT', `/api/story-tools/factions/${id}`, input),
  deleteFaction: (id: string) => request<void>('DELETE', `/api/story-tools/factions/${id}`),
  clocks: (storyId: string) => request<{ clocks: ClockDto[]; canManage: boolean }>('GET', `/api/clocks/stories/${storyId}`),
  createClock: (storyId: string, input: ClockInput) => request<{ clock: ClockDto }>('POST', `/api/clocks/stories/${storyId}`, input),
  updateClock: (id: string, input: Partial<ClockInput>) => request<{ clock: ClockDto }>('PATCH', `/api/clocks/${id}`, input),
  tickClock: (id: string, delta: number) => request<{ clock: ClockDto }>('POST', `/api/clocks/${id}/tick`, { delta }),
  deleteClock: (id: string) => request<void>('DELETE', `/api/clocks/${id}`),
  prepCheck: (storyId: string, planId?: string | null) => request<PrepCheckDto>('GET', `/api/story-tools/stories/${storyId}/prep-check${planId ? `?planId=${encodeURIComponent(planId)}` : ''}`),
  plans: (storyId: string) => request<{ plans: SessionPlanDto[] }>('GET', `/api/story-tools/stories/${storyId}/plans`),
  createPlan: (storyId: string, input: { title: string; steps?: SessionPlanDto['steps'] }) => request<{ plan: SessionPlanDto }>('POST', `/api/story-tools/stories/${storyId}/plans`, input),
  updatePlan: (id: string, input: Partial<{ title: string; steps: SessionPlanDto['steps']; current: number }>) => request<{ plan: SessionPlanDto }>('PUT', `/api/story-tools/plans/${id}`, input),
  startPlanCombat: (id: string, stepId: string) => request<PlanCombatStartDto>('POST', `/api/story-tools/plans/${id}/steps/${stepId}/start`),
  deletePlan: (id: string) => request<void>('DELETE', `/api/story-tools/plans/${id}`),
  importStory: (storyId: string, data: unknown) => request<{ imported: Record<string, number | boolean> }>('POST', `/api/story-tools/stories/${storyId}/import`, data),
  chronicle: (storyId: string) => request<{ entries: ChronicleEntryDto[] }>('GET', `/api/story-tools/stories/${storyId}/chronicle`),
  offerQuest: (id: string, input: QuestOfferInput) => request<{ quest: QuestDto }>('POST', `/api/quests/${id}/offer`, input),
  withdrawQuest: (id: string) => request<{ quest: QuestDto }>('POST', `/api/quests/${id}/withdraw`),
  revealQuest: (id: string) => request<{ quest: QuestDto }>('POST', `/api/quests/${id}/reveal`),
  mapBoard: (mapId: string, thingId: string) => request<MapBoardViewDto>('GET', `/api/quests/maps/${mapId}/boards/${thingId}`),
  respondQuest: (id: string, accept: boolean, reason = '') => request<{ quest: QuestDto }>('POST', `/api/quests/${id}/respond`, { accept, reason }),
  createQuestBoard: (storyId: string, input: { name: string; description?: string }) => request<{ board: QuestBoardDto }>('POST', `/api/quests/stories/${storyId}/boards`, input),
  updateQuestBoard: (id: string, input: { name?: string; description?: string; open?: boolean }) => request<{ board: QuestBoardDto }>('PUT', `/api/quests/boards/${id}`, input),
  deleteQuestBoard: (id: string) => request<void>('DELETE', `/api/quests/boards/${id}`),
  createQuest: (storyId: string, input: QuestInput) => request<{ quest: QuestDto }>('POST', `/api/quests/stories/${storyId}`, input),
  updateQuest: (id: string, input: Partial<QuestInput>) => request<{ quest: QuestDto }>('PUT', `/api/quests/${id}`, input),
  deleteQuest: (id: string) => request<void>('DELETE', `/api/quests/${id}`),
  setupStatus: () => request<SetupStatusDto>('GET', '/api/setup'),
  setSetupDone: (done: boolean) => request<{ done: boolean }>('PUT', '/api/setup', { done }),
  search: (q: string, locale: string) => request<{ hits: SearchHitDto[] }>('GET', `/api/search?q=${encodeURIComponent(q)}&locale=${locale}`),
  relations: (storyId: string) => request<RelationGraphDto>('GET', `/api/relations/stories/${storyId}`),
  createRelation: (storyId: string, input: Omit<RelationDto, 'id'>) => request<{ relation: RelationDto }>('POST', `/api/relations/stories/${storyId}`, input),
  updateRelation: (id: string, input: Omit<RelationDto, 'id'> & { id?: string }) => {
    const { id: _id, ...body } = input;
    return request<{ relation: RelationDto }>('PUT', `/api/relations/${id}`, body);
  },
  deleteRelation: (id: string) => request<void>('DELETE', `/api/relations/${id}`),
  npcs: (storyId: string) => request<{ npcs: NpcDto[]; canManage: boolean }>('GET', `/api/npcs/stories/${storyId}`),
  createNpc: (storyId: string, input: Partial<NpcInput>) => request<{ npc: NpcDto }>('POST', `/api/npcs/stories/${storyId}`, input),
  updateNpc: (id: string, input: Partial<NpcInput>) => request<{ npc: NpcDto }>('PUT', `/api/npcs/${id}`, input),
  deleteNpc: (id: string) => request<void>('DELETE', `/api/npcs/${id}`),
  npcMentions: (id: string) => request<{ mentions: { kind: 'post' | 'dmnote'; id: string; title: string; date: string }[] }>('GET', `/api/npcs/${id}/mentions`),
  updateNpcNote: (id: string, body: string) => request<{ ok: true }>('PUT', `/api/npcs/${id}/note`, { body }),
  maps: (storyId: string) => request<{ maps: StoryMapDto[]; canManage: boolean; characters: { id: string; name: string }[] }>('GET', `/api/maps/stories/${storyId}`),
  createMap: (storyId: string, input: { name: string; imageUrl: string; cols: number; rows: number; aspect?: number }) => request<{ map: StoryMapDto }>('POST', `/api/maps/stories/${storyId}`, input),
  createBuiltMap: (storyId: string, input: { name: string; plan: MapPlan; imageUrl: string }) => request<{ map: StoryMapDto }>('POST', `/api/maps/stories/${storyId}/built`, input),
  mapObjects: (storyId: string) => request<{ objects: OwnThingDto[] }>('GET', `/api/map-objects?storyId=${encodeURIComponent(storyId)}`),
  createMapObject: (storyId: string, input: OwnThing) => request<{ object: OwnThingDto }>('POST', `/api/map-objects?storyId=${encodeURIComponent(storyId)}`, input),
  updateMapObject: (storyId: string, id: string, input: OwnThing) => request<{ object: OwnThingDto }>('PUT', `/api/map-objects/${id}?storyId=${encodeURIComponent(storyId)}`, input),
  deleteMapObject: (storyId: string, id: string) => request<void>('DELETE', `/api/map-objects/${id}?storyId=${encodeURIComponent(storyId)}`),
  mapRooms: (storyId: string) => request<{ rooms: RoomTemplateDto[] }>('GET', `/api/map-rooms?storyId=${encodeURIComponent(storyId)}`),
  createMapRoom: (storyId: string, input: RoomTemplate) => request<{ room: RoomTemplateDto }>('POST', `/api/map-rooms?storyId=${encodeURIComponent(storyId)}`, input),
  renameMapRoom: (storyId: string, id: string, name: string) => request<{ room: RoomTemplateDto }>('PUT', `/api/map-rooms/${id}?storyId=${encodeURIComponent(storyId)}`, { name }),
  deleteMapRoom: (storyId: string, id: string) => request<void>('DELETE', `/api/map-rooms/${id}?storyId=${encodeURIComponent(storyId)}`),
  updateMapPlan: (id: string, input: { plan: MapPlan; imageUrl: string; resize?: PlanResize }) => request<{ map: StoryMapDto }>('PUT', `/api/maps/${id}/plan`, input),
  setMapGrid: (id: string, input: { cell: number; offsetX: number; offsetY: number; aspect: number }) => request<{ map: StoryMapDto }>('PUT', `/api/maps/${id}/grid`, input),
  toggleDoor: (id: string, wallId: string, input: { open: boolean; locked?: boolean }) => request<{ map: StoryMapDto }>('PUT', `/api/maps/${id}/doors/${wallId}`, input),
  doorLock: (id: string, wallId: string) => request<DoorLockViewDto>('GET', `/api/maps/${id}/doors/${encodeURIComponent(wallId)}/lock`),
  setDoorLock: (id: string, wallId: string, input: DoorLockUpdate) => request<{ map: StoryMapDto }>('PUT', `/api/maps/${id}/doors/${encodeURIComponent(wallId)}/lock`, input),
  unlockDoor: (id: string, wallId: string, input: DoorUnlockInput) => request<{ map: StoryMapDto; result: DoorUnlockResult }>('POST', `/api/maps/${id}/doors/${encodeURIComponent(wallId)}/unlock`, input),
  keys: (storyId: string) => request<{ keys: DoorKeyDto[]; characters: { id: string; name: string }[] }>('GET', `/api/keys/stories/${storyId}`),
  createKey: (storyId: string, name: string) => request<{ key: DoorKeyDto }>('POST', `/api/keys/stories/${storyId}`, { name }),
  renameKey: (id: string, name: string) => request<{ key: DoorKeyDto }>('PUT', `/api/keys/${id}`, { name }),
  deleteKey: (id: string) => request<void>('DELETE', `/api/keys/${id}`),
  giveKey: (id: string, characterIds: string[]) => request<{ key: DoorKeyDto }>('POST', `/api/keys/${id}/give`, { characterIds }),
  pullLever: (id: string, leverId: string) => request<{ map: StoryMapDto }>('POST', `/api/maps/${id}/levers/${leverId}/pull`),
  moveMapToken: (id: string, tokenId: string, x: number, y: number) => request<{ map: StoryMapDto }>('PUT', `/api/maps/${id}/tokens/${tokenId}`, { x, y }),
  mapSight: (id: string, from: string, to: string, signal?: AbortSignal) => request<{ sight: SightDto }>('GET', `/api/maps/${id}/sight?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, undefined, signal),
  applyHazard: (id: string, hazardId: string, amount: number) => request<{ map: StoryMapDto; notices: CombatNotice[] }>('POST', `/api/maps/${id}/hazards/${hazardId}/apply`, { amount }),
  dismissHazard: (id: string, hazardId: string) => request<{ map: StoryMapDto }>('DELETE', `/api/maps/${id}/hazards/${hazardId}`),
  mapDrawings: (id: string) => request<{ strokes: MapStrokeDto[] }>('GET', `/api/map-drawings/${id}`),
  liveStroke: (id: string, stroke: MapStroke) => request<void>('POST', `/api/map-drawings/${id}/live`, stroke),
  addStroke: (id: string, stroke: MapStroke) => request<{ stroke: MapStrokeDto }>('POST', `/api/map-drawings/${id}`, stroke),
  removeStroke: (id: string, strokeId: string) => request<void>('DELETE', `/api/map-drawings/${id}/strokes/${strokeId}`),
  wipeDrawings: (id: string, who: 'all' | 'mine') => request<void>('DELETE', `/api/map-drawings/${id}?who=${who}`),
  pingMap: (id: string, x: number, y: number) => request<void>('POST', `/api/maps/${id}/ping`, { x, y }),
  updateMap: (id: string, input: { name?: string; shown?: boolean; fogEnabled?: boolean; fog?: string; fogPainted?: string; markers?: StoryMapDto['markers']; starts?: StoryMapDto['starts']; tokens?: MapToken[]; walls?: StoryMapDto['walls']; autoFog?: boolean; lighting?: StoryMapDto['lighting']; indoor?: boolean; roofs?: boolean; tvView?: StoryMapDto['tvView']; skies?: StoryMapDto['skies']; links?: MapLink[]; lights?: MapLight[]; traps?: StoryMapDto['traps']; notes?: StoryMapDto['notes']; letters?: MapLetter[]; terrain?: string; building?: string; floor?: number; floorLabel?: string; soundId?: string | null; weather?: StoryMapDto['weather'] }) => request<{ map: StoryMapDto }>('PUT', `/api/maps/${id}`, input),
  travelMap: (id: string, linkId: string, input: { party: boolean; encounterId?: string | null }) => request<{ map: StoryMapDto; moved: number }>('POST', `/api/maps/${id}/links/${linkId}/travel`, input),
  updateTemplate: (id: string, templateId: string, input: MapTemplateEdit) => request<{ map: StoryMapDto }>('PUT', `/api/maps/${id}/templates/${templateId}`, input),
  shareTemplate: (id: string, input: { shape: string; size: number; ox: number; oy: number; tx: number; ty: number } & MapTemplateEdit) => request<{ map: StoryMapDto }>('POST', `/api/maps/${id}/templates`, input),
  addMapPin: (id: string, input: { x: number; y: number; label: string; color: string; shared: boolean }) => request<{ map: StoryMapDto }>('POST', `/api/maps/${id}/pins`, input),
  updateMapPin: (id: string, pinId: string, input: { x: number; y: number; label: string; color: string; shared: boolean }) => request<{ map: StoryMapDto }>('PUT', `/api/maps/${id}/pins/${pinId}`, input),
  deleteMapPin: (id: string, pinId: string) => request<{ map: StoryMapDto }>('DELETE', `/api/maps/${id}/pins/${pinId}`),
  removeTemplate: (id: string, templateId?: string) => request<{ map: StoryMapDto }>('DELETE', `/api/maps/${id}/templates${templateId ? `/${templateId}` : ''}`),
  displaySettings: (storyId: string) => request<DisplaySettingsDto>('GET', `/api/display/stories/${storyId}`),
  createDisplayLink: (storyId: string) => request<DisplaySettingsDto>('POST', `/api/display/stories/${storyId}/token`),
  revokeDisplayLink: (storyId: string) => request<DisplaySettingsDto>('DELETE', `/api/display/stories/${storyId}/token`),
  sounds: (storyId: string) => request<{ sounds: SoundDto[] }>('GET', `/api/sounds/stories/${storyId}`),
  renameSound: (id: string, name: string) => request<{ sound: SoundDto }>('PATCH', `/api/sounds/${id}`, { name }),
  deleteSound: (id: string) => request<void>('DELETE', `/api/sounds/${id}`),
  playEffect: (storyId: string, input: PlayEffect) => request<{ displays: number }>('POST', `/api/display/stories/${storyId}/effects`, input),
  setAmbience: (storyId: string, input: Partial<Ambience>) => request<DisplaySettingsDto>('PUT', `/api/display/stories/${storyId}/ambience`, input),
  setDisplayRolls: (storyId: string, rolls: boolean) => request<DisplaySettingsDto>('PUT', `/api/display/stories/${storyId}/rolls`, { rolls }),
  setDisplay: (storyId: string, state: DisplayState) => request<DisplaySettingsDto>('PUT', `/api/display/stories/${storyId}/state`, state),
  presentMap: (id: string) => request<{ map: StoryMapDto }>('POST', `/api/maps/${id}/present`),
  mapContainers: (mapId: string) => request<{ storyId: string; containers: MapContainerDto[]; characters: { id: string; name: string }[] }>('GET', `/api/containers/maps/${mapId}`),
  saveContainer: (mapId: string, input: ContainerSaveInput) => request<{ container: MapContainerDto }>('PUT', `/api/containers/maps/${mapId}`, input),
  container: (id: string) => request<{ container: MapContainerDto }>('GET', `/api/containers/${id}`),
  moveContainer: (id: string, x: number, y: number) => request<{ container: MapContainerDto }>('PUT', `/api/containers/${id}/position`, { x, y }),
  openContainer: (id: string, characterIds: string[]) => request<{ container: MapContainerDto }>('POST', `/api/containers/${id}/open`, { characterIds }),
  takeFromContainer: (id: string, input: ContainerTakeInput) => request<{ container: MapContainerDto }>('POST', `/api/containers/${id}/take`, input),
  deleteContainer: (id: string) => request<void>('DELETE', `/api/containers/${id}`),
  duplicateMap: (id: string, input: { name: string; loot: boolean }) => request<{ map: StoryMapDto }>('POST', `/api/maps/${id}/duplicate`, input),
  deleteMap: (id: string) => request<void>('DELETE', `/api/maps/${id}`),
  calendar: (storyId: string) => request<CalendarDto>('GET', `/api/calendar/stories/${storyId}`),
  saveCalendarConfig: (storyId: string, config: CalendarConfig) => request<CalendarDto>('PUT', `/api/calendar/stories/${storyId}/config`, config),
  setCalendarDate: (storyId: string, date: GameDate) => request<CalendarDto>('PUT', `/api/calendar/stories/${storyId}/date`, date),
  advanceCalendar: (storyId: string, hours: number, rest?: 'long', characterIds?: string[], charges?: { characterId: string; itemId: string; total: number }[]) => request<CalendarDto>('POST', `/api/calendar/stories/${storyId}/advance`, { hours, rest, characterIds, charges }),
  partyRest: (storyId: string) => request<PartyRestDto>('GET', `/api/calendar/stories/${storyId}/rest`),
  effects: (characterId: string) => request<CharacterEffectsDto>('GET', `/api/effects/characters/${characterId}`),
  addEffect: (characterId: string, input: EffectInput) => request<CharacterEffectsDto>('POST', `/api/effects/characters/${characterId}`, input),
  effectsRest: (characterId: string, kind: 'short' | 'long') => request<{ ended: string[] }>('POST', `/api/effects/characters/${characterId}/rest`, { kind }),
  revealEffect: (id: string, hidden: boolean) => request<CharacterEffectsDto>('PUT', `/api/effects/${id}`, { hidden }),
  endEffect: (id: string) => request<CharacterEffectsDto>('DELETE', `/api/effects/${id}`),
  addCalendarEvent: (storyId: string, input: CalendarEventInput) => request<CalendarDto>('POST', `/api/calendar/stories/${storyId}/events`, input),
  updateCalendarEvent: (id: string, input: CalendarEventInput) => request<CalendarDto>('PUT', `/api/calendar/events/${id}`, input),
  deleteCalendarEvent: (id: string) => request<CalendarDto>('DELETE', `/api/calendar/events/${id}`),
  party: (storyId: string) => request<PartyStateDto>('GET', `/api/party/stories/${storyId}`),
  partyCoins: (storyId: string, input: PartyCoinsInput) => request<PartyStateDto>('POST', `/api/party/stories/${storyId}/coins`, input),
  partySplit: (storyId: string, characterIds: string[]) => request<PartyStateDto>('POST', `/api/party/stories/${storyId}/split`, { characterIds }),
  partyAddItem: (storyId: string, input: PartyItemInput) => request<PartyStateDto>('POST', `/api/party/stories/${storyId}/items`, input),
  partyUpdateItem: (id: string, input: { name?: string; qty?: number; weight?: number; note?: string }) => request<PartyStateDto>('PATCH', `/api/party/items/${id}`, input),
  partyTakeItem: (id: string, characterId: string, qty: number) => request<PartyStateDto>('POST', `/api/party/items/${id}/take`, { characterId, qty }),
  partyDeleteItem: (id: string) => request<PartyStateDto>('DELETE', `/api/party/items/${id}`),
  shops: (storyId: string) => request<ShopsStateDto>('GET', `/api/shops/stories/${storyId}`),
  createShop: (storyId: string, input: ShopInput) => request<{ id: string; state: ShopsStateDto }>('POST', `/api/shops/stories/${storyId}`, input),
  updateShop: (id: string, input: Partial<ShopInput>) => request<ShopsStateDto>('PATCH', `/api/shops/${id}`, input),
  deleteShop: (id: string) => request<ShopsStateDto>('DELETE', `/api/shops/${id}`),
  addShopItems: (id: string, items: ShopItemInput[]) => request<ShopsStateDto>('POST', `/api/shops/${id}/items`, { items }),
  updateShopItem: (id: string, input: Partial<ShopItemInput>) => request<ShopsStateDto>('PATCH', `/api/shops/items/${id}`, input),
  deleteShopItem: (id: string) => request<ShopsStateDto>('DELETE', `/api/shops/items/${id}`),
  buyShopItem: (id: string, input: ShopBuyInput) => request<{ total: number; state: ShopsStateDto }>('POST', `/api/shops/items/${id}/buy`, input),
  sellToShop: (id: string, input: ShopSellInput) => request<{ total: number; state: ShopsStateDto }>('POST', `/api/shops/${id}/sell`, input),
  travel: (storyId: string) => request<TravelStateDto>('GET', `/api/travel/stories/${storyId}`),
  createJourney: (storyId: string, input: JourneyInput) => request<{ id: string; state: TravelStateDto }>('POST', `/api/travel/stories/${storyId}`, input),
  updateJourney: (id: string, input: Partial<JourneyInput> & { active?: boolean }) => request<TravelStateDto>('PATCH', `/api/travel/${id}`, input),
  deleteJourney: (id: string) => request<TravelStateDto>('DELETE', `/api/travel/${id}`),
  travelDay: (id: string, note = '', encounterRoll?: number) => request<{ day: JourneyDay; state: TravelStateDto }>('POST', `/api/travel/${id}/day`, { note, encounterRoll }),
  undoTravelDay: (id: string) => request<TravelStateDto>('DELETE', `/api/travel/${id}/day`),
  calendarFeed: (storyId: string) => request<CalendarFeedDto>('GET', `/api/calendar-feed/stories/${storyId}`),
  createCalendarFeed: (storyId: string) => request<CalendarFeedDto>('POST', `/api/calendar-feed/stories/${storyId}`),
  deleteCalendarFeed: (storyId: string) => request<CalendarFeedDto>('DELETE', `/api/calendar-feed/stories/${storyId}`),
  letters: (storyId: string) => request<{ letters: LetterAdminDto[]; characters: { id: string; name: string }[] }>('GET', `/api/letters/stories/${storyId}`),
  createLetter: (storyId: string, input: LetterInput) => request<{ letter: LetterAdminDto }>('POST', `/api/letters/stories/${storyId}`, input),
  updateLetter: (id: string, input: LetterInput) => request<{ letter: LetterAdminDto }>('PUT', `/api/letters/${id}`, input),
  deleteLetter: (id: string) => request<void>('DELETE', `/api/letters/${id}`),
  giveLetter: (id: string, characterIds: string[], from: string) => request<{ letter: LetterAdminDto }>('POST', `/api/letters/${id}/give`, { characterIds, from }),
  letter: (id: string) => request<{ letter: LetterDto }>('GET', `/api/letters/${id}`),
  mapLetter: (mapId: string, markId: string) => request<MapLetterViewDto>('GET', `/api/letters/maps/${mapId}/${encodeURIComponent(markId)}`),
  takeMapLetter: (mapId: string, markId: string, characterId: string) => request<{ letter: LetterDto; stays: boolean }>('POST', `/api/letters/maps/${mapId}/${encodeURIComponent(markId)}/take`, { characterId }),
  handouts: (storyId: string) => request<{ handouts: HandoutDto[]; canManage: boolean }>('GET', `/api/handouts/stories/${storyId}`),
  handout: (id: string) => request<{ handout: HandoutDto }>('GET', `/api/handouts/${id}`),
  createHandout: (storyId: string, input: HandoutInput) => request<{ handout: HandoutDto; shownTo: number }>('POST', `/api/handouts/stories/${storyId}`, input),
  pinHandout: (id: string, pinned: boolean) => request<{ handout: HandoutDto }>('POST', `/api/handouts/${id}/pin`, { pinned }),
  showHandout: (id: string) => request<{ handout: HandoutDto; shownTo: number }>('POST', `/api/handouts/${id}/show`),
  deleteHandout: (id: string) => request<void>('DELETE', `/api/handouts/${id}`),
  uploadDmNoteImage: (storyId: string, image: string) => request<{ url: string }>('POST', `/api/dm-notes/stories/${storyId}/images`, { image }),
  shareDmNote: (id: string, input: DmNoteShareInput) => request<{ note: DmNoteDto }>('POST', `/api/dm-notes/${id}/share`, input),
  dmNoteEncounter: (id: string) => request<{ encounterId: string }>('POST', `/api/dm-notes/${id}/encounter`),
  deleteItem: (id: string) => request<void>('DELETE', `/api/items/${id}`),
  characterItems: (characterId: string) => request<CharacterItemsDto>('GET', `/api/items/character/${characterId}`),
  consumeItem: (id: string, characterId: string) => request<void>('POST', `/api/items/${id}/consume`, { characterId }),
  transferItem: (id: string, fromCharacterId: string, toCharacterId: string | null) => request<void>('POST', `/api/items/${id}/transfer`, { fromCharacterId, toCharacterId }),

  // Gegenstands-Datenbank
  catalog: (storyId?: string | null) => request<{ items: CatalogItemDto[] }>('GET', `/api/catalog${storyId ? `?storyId=${storyId}` : ''}`),
  storyCatalog: (storyId: string) => request<{ items: CatalogItemDto[] }>('GET', `/api/catalog/stories/${storyId}`),
  createStandardItem: (input: CatalogItemInput) => request<{ item: CatalogItemDto }>('POST', '/api/catalog/standard', input),
  updateCatalogItem: (id: string, input: CatalogItemInput) => request<{ item: CatalogItemDto }>('PUT', `/api/catalog/${id}`, input),
  deleteCatalogItem: (id: string) => request<void>('DELETE', `/api/catalog/${id}`),
  createStoryCatalogItem: (storyId: string, input: CatalogItemInput) => request<{ item: CatalogItemDto }>('POST', `/api/catalog/stories/${storyId}`, input),
  overrideCatalogItem: (storyId: string, baseId: string, input: CatalogItemInput) => request<{ item: CatalogItemDto }>('PUT', `/api/catalog/stories/${storyId}/override/${baseId}`, input),
  hideCatalogItem: (storyId: string, baseId: string) => request<void>('POST', `/api/catalog/stories/${storyId}/hide/${baseId}`),
  revertCatalogItem: (storyId: string, baseId: string) => request<void>('DELETE', `/api/catalog/stories/${storyId}/override/${baseId}`),

  // Benachrichtigungen
  notifications: () => request<{ notifications: NotificationDto[]; unread: number }>('GET', '/api/notifications'),
  markNotificationsRead: () => request<void>('POST', '/api/notifications/read', {}),
  clearNotifications: () => request<void>('DELETE', '/api/notifications'),
};
