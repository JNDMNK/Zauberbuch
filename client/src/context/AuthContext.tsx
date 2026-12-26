import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { canDeleteSpells, canWriteSpells, isEditorRole, type AppConfigDto, type Locale, type UserDto } from '@zauberbuch/shared';
import { clearDrafts } from '../lib/mapDrafts';
import { clearOfflineData, disablePush } from '../lib/pwa';
import { api } from '../lib/api';
import { storedLanguage, storeLanguage } from '../i18n';
import { asLocale } from '../lib/spellText';

interface AuthApi {
  user: UserDto | null;
  config: AppConfigDto | null;
  loading: boolean;
  isAdmin: boolean;
  /** Admin oder Dungeon Master */
  isEditor: boolean;
  /** Darf Zauber anlegen/bearbeiten/duplizieren (Editor oder Zusatzrecht) */
  canWriteSpells: boolean;
  /** Darf Zauber löschen (Editor) */
  canDeleteSpells: boolean;
  /** Dungeon Master in mindestens einer Geschichte (verwaltet dort magische Gegenstände) */
  isStoryDm: boolean;
  /** Zugang zur Verwaltung: Zauber bearbeiten, Moderator/Admin oder Dungeon Master einer Geschichte */
  canAccessAdmin: boolean;
  /** Prüfung „Dungeon Master einer Geschichte?“ läuft noch */
  storyDmLoading: boolean;
  language: Locale;
  /** Anmelden; mit Zwei-Faktor-Anmeldung kommt statt des Benutzers ein Ticket für den zweiten Schritt */
  login: (identifier: string, password: string) => Promise<UserDto | { ticket: string }>;
  completeLogin: (ticket: string, code: string) => Promise<UserDto>;
  /** Anmeldung mit Passkey (Browser-Dialog) */
  loginWithPasskey: () => Promise<UserDto>;
  logout: () => Promise<void>;
  setUser: (user: UserDto) => void;
  setLanguage: (lang: Locale) => void;
  favoriteIds: Set<string>;
  isFavorite: (spellId: string) => boolean;
  /** Optimistisches Umschalten; bei Fehler wird zurückgesetzt und der Fehler geworfen. */
  toggleFavorite: (spellId: string) => Promise<boolean>;
}

const AuthContext = createContext<AuthApi | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  const [user, setUserState] = useState<UserDto | null>(null);
  const [config, setConfig] = useState<AppConfigDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const pending = useRef(new Set<string>());

  const loadFavorites = useCallback(async () => {
    try {
      const { spellIds } = await api.favorites();
      setFavoriteIds(new Set(spellIds));
    } catch {
      setFavoriteIds(new Set());
    }
  }, []);

  const applyUser = useCallback(
    (u: UserDto | null) => {
      setUserState(u);
      if (u) {
        void i18n.changeLanguage(u.language);
        void loadFavorites();
      } else {
        setFavoriteIds(new Set());
      }
    },
    [i18n, loadFavorites],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cfg, me] = await Promise.all([api.config(), api.me()]);
        if (cancelled) return;
        setConfig(cfg);
        if (me.user) applyUser(me.user);
        else if (!storedLanguage()) void i18n.changeLanguage(cfg.defaultLanguage);
      } catch {
        // Server nicht erreichbar – App bleibt im Gastmodus nutzbar
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyUser, i18n]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const r = await api.login(identifier, password);
      if (r.twoFactor && r.ticket) return { ticket: r.ticket };
      applyUser(r.user!);
      return r.user!;
    },
    [applyUser],
  );
  const loginWithPasskey = useCallback(async () => {
    const { startAuthentication } = await import('@simplewebauthn/browser');
    const { options, flowId } = await api.passkeyLoginOptions();
    const response = await startAuthentication({ optionsJSON: options });
    const { user: u } = await api.passkeyLogin(flowId, response);
    applyUser(u);
    return u;
  }, [applyUser]);
  const completeLogin = useCallback(
    async (ticket: string, code: string) => {
      const { user: u } = await api.loginSecondFactor(ticket, code);
      applyUser(u);
      return u;
    },
    [applyUser],
  );

  const logout = useCallback(async () => {
    // Gerät freigeben: Push-Abo entfernen und zwischengespeicherte Daten löschen
    await disablePush().catch(() => undefined);
    clearOfflineData();
    clearDrafts();
    await api.logout().catch(() => undefined);
    applyUser(null);
  }, [applyUser]);

  const setLanguage = useCallback(
    (lang: Locale) => {
      void i18n.changeLanguage(lang);
      storeLanguage(lang);
      if (user) {
        setUserState({ ...user, language: lang });
        api.updateMe(lang).catch(() => undefined);
      }
    },
    [i18n, user],
  );

  const toggleFavorite = useCallback(async (spellId: string) => {
    if (pending.current.has(spellId)) return favoriteIds.has(spellId);
    const wasFavorite = favoriteIds.has(spellId);
    const update = (fav: boolean) =>
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (fav) next.add(spellId);
        else next.delete(spellId);
        return next;
      });
    update(!wasFavorite);
    pending.current.add(spellId);
    try {
      if (wasFavorite) await api.removeFavorite(spellId);
      else await api.addFavorite(spellId);
      return !wasFavorite;
    } catch (err) {
      update(wasFavorite);
      throw err;
    } finally {
      pending.current.delete(spellId);
    }
  }, [favoriteIds]);

  // Dungeon Master einer Geschichte? (Zugang zu Verwaltung → Magische Gegenstände)
  const [storyDm, setStoryDm] = useState(false);
  /** Benutzer, für den die Prüfung abgeschlossen ist (sonst läuft sie noch) */
  const [storyDmFor, setStoryDmFor] = useState<string | null>(null);
  const storyDmLoading = Boolean(user) && storyDmFor !== `${user?.id}:${user?.role}`;
  useEffect(() => {
    if (!user) {
      setStoryDm(false);
      setStoryDmFor(null);
      return;
    }
    const key = `${user.id}:${user.role}`;
    let cancelled = false;
    api
      .itemStories()
      .then((r) => !cancelled && setStoryDm(r.stories.length > 0))
      .catch(() => !cancelled && setStoryDm(false))
      .finally(() => !cancelled && setStoryDmFor(key));
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.role]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo<AuthApi>(
    () => ({
      user,
      config,
      loading,
      isAdmin: user?.role === 'admin',
      isEditor: isEditorRole(user?.role),
      canWriteSpells: canWriteSpells(user),
      canDeleteSpells: canDeleteSpells(user),
      isStoryDm: storyDm,
      canAccessAdmin: canWriteSpells(user) || storyDm,
      storyDmLoading,
      language: asLocale(i18n.language),
      login,
      completeLogin,
      loginWithPasskey,
      logout,
      setUser: setUserState,
      setLanguage,
      favoriteIds,
      isFavorite: (id) => favoriteIds.has(id),
      toggleFavorite,
    }),
    [user, config, loading, i18n.language, login, completeLogin, loginWithPasskey, logout, setLanguage, favoriteIds, toggleFavorite, storyDm, storyDmLoading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
