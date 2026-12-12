import { Suspense } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router";
import { ComingSoonPage } from "../features/ComingSoonPage";
import { HomePage } from "../features/home/HomePage";
import { AuthProvider, useAuth } from "./auth";
import { Layout } from "./Layout";
import {
  AccessPage,
  AdminPage,
  AdminVideoPage,
  AuthPage,
  CategoriesAdminPage,
  CategoryPage,
  ChannelPage,
  ChooseMethodPage,
  CommentsPage,
  CoursePage,
  FoldersPage,
  HistoryPage,
  InvitesPage,
  JobsPage,
  JoinPage,
  LibraryPage,
  LikedPage,
  OnlinePage,
  OverviewPage,
  PeoplePage,
  PlaylistPage,
  PlaylistsPage,
  ProfilePage,
  PublicVideoPage,
  SearchPage,
  SetPage,
  SharedPage,
  SitePage,
  SubtitlesPage,
  TitleRulesPage,
  UploadPage,
  VideoPage,
  VideosPage,
} from "./lazyPages";
import { PageLoading } from "./PageLoading";
import { StartupProblem } from "./StartupProblem";
import { SiteProvider } from "./site";

// App shows the login until someone is logged in, then FranzPLAY.
export function App() {
  return (
    <SiteProvider>
      <AuthProvider>
        <Suspense fallback={<PageLoading />}>
          <Gate />
        </Suspense>
      </AuthProvider>
    </SiteProvider>
  );
}

function Gate() {
  const { state } = useAuth();
  // An invite link opens its own page, logged in or not.
  const { pathname } = useLocation();
  const invite = pathname === "/invito";
  // A public link opens its video for anybody, logged in or not.
  if (pathname.startsWith("/p/") && (state.kind === "signed-out" || state.kind === "signed-in")) {
    return <PublicVideoPage />;
  }
  if (invite && (state.kind === "signed-out" || state.kind === "signed-in")) {
    return <JoinPage />;
  }
  switch (state.kind) {
    case "loading":
      return <div aria-busy="true" />;
    case "error":
      return <StartupProblem />;
    case "signed-out":
      return (
        <AuthPage
          mode={state.setupNeeded ? "setup" : "login"}
          setupCode={state.setupCodeNeeded}
          openRegistration={state.openRegistration}
        />
      );
    case "signed-in":
      return state.account.mustChooseMethod ? <ChooseMethodPage /> : <Pages />;
  }
}

// OldCategory sends the old address of a category to its new one.
function OldCategory() {
  const name = useParams().name ?? "";
  return <Navigate to={`/libreria/categorie/${encodeURIComponent(name)}`} replace />;
}

// Pages lists every page of FranzPLAY and its address.
function Pages() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="playlist" element={<PlaylistsPage />} />
        <Route path="playlist/:id" element={<PlaylistPage />} />
        <Route path="profilo" element={<ProfilePage />} />
        <Route path="carica" element={<UploadPage />} />
        <Route path="canale/:id" element={<ChannelPage />} />
        <Route path="cerca" element={<SearchPage />} />
        <Route path="video/:id" element={<VideoPage />} />
        <Route path="cronologia" element={<HistoryPage />} />
        <Route path="mi-piace" element={<LikedPage />} />
        <Route path="condivisi" element={<SharedPage />} />
        <Route path="libreria" element={<LibraryPage view="categorie" />} />
        <Route path="libreria/corsi" element={<LibraryPage view="corsi" />} />
        <Route path="libreria/set" element={<LibraryPage view="set" />} />
        <Route path="libreria/categorie/:name" element={<CategoryPage />} />
        <Route path="corso/:id" element={<CoursePage />} />
        <Route path="set/:id" element={<SetPage />} />
        {/* The old addresses of the categories, from before the Libreria:
            links saved or shared keep working. */}
        <Route path="categorie" element={<Navigate to="/libreria" replace />} />
        <Route path="categorie/:name" element={<OldCategory />} />
        <Route path="admin" element={<AdminPage />}>
          <Route index element={null} />
          <Route path="riepilogo" element={<OverviewPage />} />
          <Route path="persone" element={<PeoplePage />} />
          <Route path="inviti" element={<InvitesPage />} />
          <Route path="accessi" element={<AccessPage />} />
          <Route path="video" element={<VideosPage />} />
          <Route path="video/:id" element={<AdminVideoPage />} />
          <Route path="categorie" element={<CategoriesAdminPage />} />
          <Route path="sottotitoli" element={<SubtitlesPage />} />
          <Route path="regole-titoli" element={<TitleRulesPage />} />
          <Route path="commenti" element={<CommentsPage />} />
          <Route path="cartelle" element={<FoldersPage />} />
          <Route path="internet" element={<OnlinePage />} />
          <Route path="lavori" element={<JobsPage />} />
          <Route path="sito" element={<SitePage />} />
        </Route>
        <Route
          path="*"
          element={
            <ComingSoonPage title="Pagina non trovata" text="Questo indirizzo non esiste." />
          }
        />
      </Route>
    </Routes>
  );
}
