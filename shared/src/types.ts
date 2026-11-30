import { z } from 'zod';
import type { CastingTime, DamageType, Locale, Role, School, SpellClass } from './enums';

export interface SpellTranslationDto {
  name: string;
  materialDescription: string | null;
  castingTimeText: string | null;
  rangeText: string | null;
  durationText: string | null;
  description?: string;
  higherLevels?: string | null;
}

export interface SpellDto {
  id: string;
  slug: string;
  level: number;
  school: School;
  castingTime: CastingTime;
  range: string;
  components: { verbal: boolean; somatic: boolean; material: boolean };
  concentration: boolean;
  ritual: boolean;
  duration: string;
  classes: SpellClass[];
  /** Eigene Wiki-Klassen (IDs) */
  wikiClasses: string[];
  source: string;
  isHomebrew: boolean;
  /** Schaden/Heilung, z. B. { dice: "8d6", type: "fire" } – null, wenn nicht vorhanden */
  damage: { dice: string; type: DamageType } | null;
  translations: Partial<Record<Locale, SpellTranslationDto>>;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedSpells {
  items: SpellDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface UserDto {
  id: string;
  username: string;
  email: string | null;
  role: Role;
  /** Zusatzrecht: Zauber anlegen/bearbeiten/duplizieren */
  canEditSpells: boolean;
  /** Admin: Kampfhilfe im Spielermodus */
  combatAsPlayer: boolean;
  /** Geschichten-Ansicht: aktive Geschichte (null = Allgemein) */
  activeStoryId: string | null;
  language: Locale;
  createdAt: string;
  /** Profilbild (Bild-URL mit Versionsangabe) oder null */
  avatarUrl: string | null;
  /** Zwei-Faktor-Anmeldung (Authenticator-App) aktiv */
  twoFactorEnabled: boolean;
  /** eingeladen, Passwort noch nicht gesetzt */
  invitePending: boolean;
}

/** URL des Profilbilds; die Versionsangabe sorgt dafür, dass Browser ein neues Bild sofort laden */
export const avatarUrlFor = (userId: string, updatedAt: Date | string | null | undefined) =>
  updatedAt ? `/api/avatars/${userId}?v=${new Date(updatedAt).getTime()}` : null;

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface AppConfigDto {
  defaultLanguage: Locale;
  version: string;
  /** E-Mail-Versand eingerichtet („Passwort vergessen“ verfügbar) */
  mailEnabled: boolean;
}

export interface ImportPreviewItem {
  index: number;
  slug: string | null;
  name: string | null;
  status: 'new' | 'duplicate' | 'invalid';
  errors?: string[];
}

export interface ImportPreviewResult {
  items: ImportPreviewItem[];
  summary: { total: number; new: number; duplicate: number; invalid: number };
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  invalid: number;
}

export interface SpellbookOwnerDto {
  id: string;
  username: string;
  role: Role;
  spellCount: number;
}

export interface UserExportEntry {
  username: string;
  email: string | null;
  role: Role;
  canEditSpells: boolean;
  language: Locale;
  passwordHash?: string;
  favorites: string[];
  createdAt: string;
}

export interface UserExportFile {
  format: 'zauberbuch-users';
  version: 1;
  exportedAt: string;
  includesPasswords: boolean;
  users: UserExportEntry[];
}

export type UserImportStatus = 'new' | 'exists' | 'update' | 'self' | 'no_password' | 'conflict' | 'invalid';

export interface UserImportPreviewItem {
  index: number;
  username: string | null;
  role: Role | null;
  favorites: number;
  status: UserImportStatus;
  errors?: string[];
}

export interface UserImportPreview {
  items: UserImportPreviewItem[];
  summary: Record<UserImportStatus, number> & { total: number };
}

export interface UserImportResult {
  created: number;
  updated: number;
  skipped: number;
  invalid: number;
  favoritesLinked: number;
  favoritesMissing: number;
}

/** Benachrichtigung in der App; Text wird im Client aus type + data gebildet */
export interface NotificationDto {
  id: string;
  type: string;
  data: Record<string, string>;
  createdAt: string;
  readAt: string | null;
}

/**
 * Inhalt in der gewählten Sprache: auf Englisch die englische Fassung, falls hinterlegt – sonst die deutsche.
 * Gespeicherte Verweise (z. B. Sprachen im Charakterbogen) nutzen weiterhin den deutschen Namen.
 */
export const localized = (de: string, en: string | null | undefined, lang: string) => (lang === 'en' && en?.trim() ? en : de);

/** Automatische Sicherungen (Verwaltung → Import / Export) */
export const autoBackupSettingsSchema = z.object({
  enabled: z.boolean(),
  /** Abstand in Stunden */
  intervalHours: z.number().int().min(1).max(24 * 30),
  /** so viele automatische Sicherungen aufbewahren */
  keep: z.number().int().min(1).max(365),
});
export type AutoBackupSettings = z.infer<typeof autoBackupSettingsSchema>;

export interface BackupFileDto {
  name: string;
  /** auto = Zeitplan, manual = „Jetzt sichern“, safety = Sicherheitskopie vor einem Import (.db) */
  kind: 'auto' | 'manual' | 'safety';
  size: number;
  createdAt: string;
  /** direkt wiederherstellbar (Gesamtsicherung); .db-Kopien nur zum Herunterladen */
  restorable: boolean;
}

/** Externes Sicherungsziel (Verwaltung → Import/Export → Externe Sicherung) */
export const REMOTE_BACKUP_TYPES = ['webdav', 's3', 'folder'] as const;
export type RemoteBackupType = (typeof REMOTE_BACKUP_TYPES)[number];
const trimmed = (max: number) => z.string().trim().max(max).default('');
export const remoteBackupSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    type: z.enum(REMOTE_BACKUP_TYPES).default('webdav'),
    /** so viele automatische Sicherungen am Ziel behalten (manuelle bleiben) */
    keep: z.number().int().min(1).max(365).default(30),
    /** WebDAV: Ordner-URL, z. B. https://cloud.example.org/remote.php/dav/files/ich/Zauberbuch/ */
    url: trimmed(500),
    user: trimmed(200),
    /** undefined = gespeichertes Passwort behalten */
    pass: z.string().max(500).optional(),
    /** S3: Endpoint, z. B. https://s3.eu-central-1.amazonaws.com */
    endpoint: trimmed(500),
    region: trimmed(64),
    bucket: trimmed(200),
    prefix: trimmed(200),
    accessKeyId: trimmed(200),
    secretAccessKey: z.string().max(500).optional(),
    /** Pfad-Stil (MinIO u. a.): endpoint/bucket/key statt bucket.endpoint/key */
    pathStyle: z.boolean().default(true),
    /** Ordner im Container, z. B. /backup-nas (eingebundene SMB-/NFS-Freigabe) */
    folder: trimmed(500),
  })
  .superRefine((v, ctx) => {
    if (!v.enabled) return;
    if (v.type === 'webdav' && !/^https?:\/\//.test(v.url)) ctx.addIssue({ code: 'custom', path: ['url'], message: 'remote_url_invalid' });
    if (v.type === 's3') {
      if (!/^https?:\/\//.test(v.endpoint)) ctx.addIssue({ code: 'custom', path: ['endpoint'], message: 'remote_url_invalid' });
      if (!v.bucket) ctx.addIssue({ code: 'custom', path: ['bucket'], message: 'required' });
      if (!v.accessKeyId) ctx.addIssue({ code: 'custom', path: ['accessKeyId'], message: 'required' });
    }
    if (v.type === 'folder' && !v.folder.startsWith('/')) ctx.addIssue({ code: 'custom', path: ['folder'], message: 'remote_folder_invalid' });
  });
export type RemoteBackupSettingsInput = z.input<typeof remoteBackupSettingsSchema>;

export interface RemoteBackupDto {
  settings: Omit<z.infer<typeof remoteBackupSettingsSchema>, 'pass' | 'secretAccessKey'> & { hasPass: boolean; hasSecret: boolean };
  state: { lastSuccessAt: string | null; lastFile: string | null; lastError: string | null; lastErrorAt: string | null };
}
