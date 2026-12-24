import { Navigate, Outlet, Route, Routes, useLocation, useParams, type Location } from 'react-router-dom';
import { Layout } from './components/Layout';
import { WikiLinkProvider } from './components/wiki/WikiLinks';
import { RequireAuth } from './components/RequireAuth';
import { SpellModal } from './components/SpellModal';
import { SpellsPage } from './pages/SpellsPage';
import { StartPage } from './pages/StartPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { useAuth } from './context/AuthContext';
import { PageSpinner } from './components/ui';
import type { ReactNode } from 'react';
import { EDITOR_ROLES, canWriteSpells } from '@zauberbuch/shared';
import { lazyPage } from './lib/lazyPage';

/* Seiten werden erst bei Bedarf geladen (kleineres Startpaket); häufige lädt preloadPages() im Leerlauf vor */
const SpellPage = lazyPage(() => import('./pages/SpellPage'), 'SpellPage');
const SpellCardsPage = lazyPage(() => import('./pages/SpellCardsPage'), 'SpellCardsPage');
const ResetPasswordPage = lazyPage(() => import('./pages/ResetPasswordPage'), 'ResetPasswordPage');
const RevokeSessionPage = lazyPage(() => import('./pages/RevokeSessionPage'), 'RevokeSessionPage');
const AccountPage = lazyPage(() => import('./pages/AccountPage'), 'AccountPage');
const SetupWizardPage = lazyPage(() => import('./pages/SetupWizardPage'), 'SetupWizardPage');
const AdminLayout = lazyPage(() => import('./pages/admin/AdminLayout'), 'AdminLayout');
const AdminSpellsPage = lazyPage(() => import('./pages/admin/AdminSpellsPage'), 'AdminSpellsPage');
const SpellFormPage = lazyPage(() => import('./pages/admin/SpellFormPage'), 'SpellFormPage');
const ImportExportPage = lazyPage(() => import('./pages/admin/ImportExportPage'), 'ImportExportPage');
const MailSettingsPage = lazyPage(() => import('./pages/admin/MailSettingsPage'), 'MailSettingsPage');
const StatusPage = lazyPage(() => import('./pages/admin/StatusPage'), 'StatusPage');
const UsersPage = lazyPage(() => import('./pages/admin/UsersPage'), 'UsersPage');
const StoriesAdminPage = lazyPage(() => import('./pages/admin/StoriesAdminPage'), 'StoriesAdminPage');
const ItemsAdminPage = lazyPage(() => import('./pages/admin/ItemsAdminPage'), 'ItemsAdminPage');
const SourcesAdminPage = lazyPage(() => import('./pages/admin/SourcesAdminPage'), 'SourcesAdminPage');
const CharactersPage = lazyPage(() => import('./pages/CharactersPage'), 'CharactersPage');
const CharacterSheetPage = lazyPage(() => import('./pages/CharacterSheetPage'), 'CharacterSheetPage');
const BoardPage = lazyPage(() => import('./pages/BoardPage'), 'BoardPage');
const WikiPage = lazyPage(() => import('./pages/WikiPage'), 'WikiPage');
const BoardTrashPage = lazyPage(() => import('./pages/BoardTrashPage'), 'BoardTrashPage');
const TrashPage = lazyPage(() => import('./pages/TrashPage'), 'TrashPage');
const CombatPage = lazyPage(() => import('./pages/CombatPage'), 'CombatPage');
const DmHubPage = lazyPage(() => import('./pages/DmHubPage'), 'DmHubPage');
const EncounterPage = lazyPage(() => import('./pages/EncounterPage'), 'EncounterPage');
const BestiaryPage = lazyPage(() => import('./pages/BestiaryPage'), 'BestiaryPage');
const DisplayPage = lazyPage(() => import('./pages/DisplayPage'), 'DisplayPage');
const SpellbooksPage = lazyPage(() => import('./pages/admin/SpellbooksPage'), 'SpellbooksPage');
const UserSpellbookPage = lazyPage(() => import('./pages/admin/SpellbooksPage'), 'UserSpellbookPage');

export default function App() {
  const location = useLocation();
  // Wird eine Karte angeklickt, bleibt die Liste im Hintergrund und das Detail öffnet als Modal
  const background = (location.state as { background?: Location } | null)?.background;

  return (
    <WikiLinkProvider>
      <Routes location={background ?? location}>
        {/* Tisch-Anzeige (TV): ohne Anmeldung und ohne App-Rahmen, nur mit geheimem Link */}
        <Route path="tisch/:token" element={<DisplayPage />} />
        <Route element={<Layout />}>
          {/* Einzige öffentliche Seite: ohne Anmeldung landet man immer hier */}
          <Route path="login" element={<LoginPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route path="revoke-session" element={<RevokeSessionPage />} />
          <Route
            element={
              <RequireAuth>
                <Outlet />
              </RequireAuth>
            }
          >
            <Route path="start" element={<StartPage />} />
            <Route index element={<SpellsPage key="all" />} />
            <Route path="spellbook" element={<SpellsPage key="spellbook" favoritesPage />} />
            <Route path="favorites" element={<Navigate to="/spellbook" replace />} />
            <Route path="register" element={<Navigate to="/" replace />} />
            <Route path="spells/:slug" element={<SpellPage />} />
            <Route path="spell-cards" element={<SpellCardsPage />} />
            <Route path="characters" element={<CharactersPage />} />
            <Route path="characters/:id" element={<CharacterSheetPage />} />
            <Route path="board" element={<BoardPage />} />
            <Route
              path="board/trash"
              element={
                <RequireAuth roles={['admin']}>
                  <BoardTrashPage />
                </RequireAuth>
              }
            />
            <Route path="trash" element={<TrashPage />} />
            <Route path="board/:storyId" element={<BoardPage />} />
            <Route path="wiki" element={<WikiPage />} />
            <Route path="combat" element={<CombatPage />} />
            <Route path="combat/bestiary" element={<BestiaryPage />} />
            <Route path="combat/:id" element={<EncounterPage />} />
            <Route path="dm" element={<DmHubPage />} />
            <Route path="dm/:storyId" element={<DmHubPage />} />
            <Route path="dm/:storyId/combat/:id" element={<DmHubPage />} />
            <Route path="dm/:storyId/:section" element={<DmHubPage />} />
            <Route path="dm-screen" element={<Navigate to="/dm" replace />} />
            <Route path="dm-screen/:storyId" element={<LegacyDmScreenRedirect />} />
            <Route
              path="spellbooks"
              element={
                <RequireAuth roles={EDITOR_ROLES}>
                  <SpellbooksPage />
                </RequireAuth>
              }
            />
            <Route
              path="spellbooks/:userId"
              element={
                <RequireAuth roles={EDITOR_ROLES}>
                  <UserSpellbookPage />
                </RequireAuth>
              }
            />
            <Route path="account" element={<AccountPage />} />
            <Route
              path="setup"
              element={
                <AdminOnly>
                  <SetupWizardPage />
                </AdminOnly>
              }
            />
            <Route
              path="admin"
              element={
                <AdminGuard>
                  <AdminLayout />
                </AdminGuard>
              }
            >
              <Route index element={<AdminIndex />} />
              <Route
                path="spells"
                element={
                  <RequireAuth allow={canWriteSpells}>
                    <AdminSpellsPage />
                  </RequireAuth>
                }
              />
              <Route
                path="spells/new"
                element={
                  <RequireAuth allow={canWriteSpells}>
                    <SpellFormPage key="new" />
                  </RequireAuth>
                }
              />
              <Route
                path="spells/:slug/edit"
                element={
                  <RequireAuth allow={canWriteSpells}>
                    <SpellFormPage />
                  </RequireAuth>
                }
              />
              <Route path="items" element={<ItemsAdminPage />} />
              <Route path="catalog" element={<Navigate to="/wiki?tab=weapon" replace />} />
              <Route
                path="sources"
                element={
                  <RequireAuth roles={EDITOR_ROLES}>
                    <SourcesAdminPage />
                  </RequireAuth>
                }
              />
              <Route
                path="stories"
                element={
                  <StoriesGuard>
                    <StoriesAdminPage />
                  </StoriesGuard>
                }
              />
              <Route path="spellbooks" element={<Navigate to="/spellbooks" replace />} />
              <Route path="spellbooks/:userId" element={<LegacySpellbookRedirect />} />
              <Route path="characters" element={<Navigate to="/characters" replace />} />
              <Route
                path="import-export"
                element={
                  <RequireAuth roles={['admin']}>
                    <ImportExportPage />
                  </RequireAuth>
                }
              />
              <Route
                path="users"
                element={
                  <RequireAuth roles={['admin']}>
                    <UsersPage />
                  </RequireAuth>
                }
              />
              <Route
                path="mail"
                element={
                  <RequireAuth roles={['admin']}>
                    <MailSettingsPage />
                  </RequireAuth>
                }
              />
              <Route
                path="status"
                element={
                  <RequireAuth roles={['admin']}>
                    <StatusPage />
                  </RequireAuth>
                }
              />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
      {background && (
        <Routes>
          <Route path="/spells/:slug" element={<SpellModal />} />
        </Routes>
      )}
    </WikiLinkProvider>
  );
}

/** Alte Adresse /admin/spellbooks/:userId -> /spellbooks/:userId */
function LegacySpellbookRedirect() {
  const { userId } = useParams();
  return <Navigate to={`/spellbooks/${userId ?? ''}`} replace />;
}

/** Alte Adresse /dm-screen/:storyId -> /dm/:storyId (auch aus Benachrichtigungen) */
function LegacyDmScreenRedirect() {
  const { storyId } = useParams();
  return <Navigate to={`/dm/${storyId ?? ''}`} replace />;
}

/** Verwaltung: Zauber-Bearbeiter, Moderator/Admin oder Dungeon Master einer Geschichte (magische Gegenstände) */
function AdminGuard({ children }: { children: ReactNode }) {
  const { user, loading, canAccessAdmin, storyDmLoading } = useAuth();
  if (loading) return <PageSpinner />;
  if (!user) return <Navigate to="/login" replace />;
  // Zauber-Bearbeiter dürfen sofort; sonst erst nach der Prüfung „DM einer Geschichte?“ entscheiden
  if (!canAccessAdmin && storyDmLoading) return <PageSpinner />;
  if (!canAccessAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** nur Admins (Einrichtungs-Assistent) */
function AdminOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <PageSpinner />;
  if (user?.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Geschichten: Admin/Moderator (alle) und Dungeon Master (ihre Geschichten) */
function StoriesGuard({ children }: { children: ReactNode }) {
  const { isEditor, isStoryDm, storyDmLoading } = useAuth();
  if (!isEditor && storyDmLoading) return <PageSpinner />;
  if (!isEditor && !isStoryDm) return <Navigate to="/admin" replace />;
  return <>{children}</>;
}

/** Startseite der Verwaltung: Zauber, sonst magische Gegenstände */
function AdminIndex() {
  const { user } = useAuth();
  return <Navigate to={canWriteSpells(user) ? 'spells' : 'items'} replace />;
}
