import React, { useState, useEffect, Suspense, lazy } from 'react';
import HomeView from '../views/HomeView';
import { authService } from '../admin/services/authService';

// Lazy-loaded Public Views (split out of initial landing bundle)
const WatchView = lazy(() => import('../views/WatchView'));
const WatchSeriesView = lazy(() => import('../views/WatchSeriesView'));
const WatchAnimeView = lazy(() => import('../views/WatchAnimeView'));
const AnimeListView = lazy(() => import('../views/AnimeListView'));
const PlayerView = lazy(() => import('../views/PlayerView'));
const SearchView = lazy(() => import('../views/SearchView'));
const YearsView = lazy(() => import('../views/YearsView'));
const ListView = lazy(() => import('../views/ListView'));
const FavoritesView = lazy(() => import('../views/FavoritesView'));
const HistoryView = lazy(() => import('../views/HistoryView'));
const SettingsView = lazy(() => import('../views/SettingsView'));
const FeedbackView = lazy(() => import('../views/FeedbackView'));
const AboutView = lazy(() => import('../views/AboutView'));

// Lazy-loaded Admin CMS Pages (zero bytes downloaded by regular users)
const LoginPage = lazy(() => import('../admin/pages/LoginPage'));
const DashboardPage = lazy(() => import('../admin/pages/DashboardPage'));
const MoviesPage = lazy(() => import('../admin/pages/MoviesPage'));
const SlidesPage = lazy(() => import('../admin/pages/SlidesPage'));
const FileManagerPage = lazy(() => import('../admin/pages/FileManagerPage'));
const PlayerAdsPage = lazy(() => import('../admin/pages/PlayerAdsPage'));
const SettingsPage = lazy(() => import('../admin/pages/SettingsPage'));

function RouteFallback() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '45vh', padding: '24px' }}>
      <div className="skeleton-card" style={{ width: '100%', maxWidth: '720px', height: '180px', borderRadius: '14px' }} />
    </div>
  );
}

function parseLocation() {
  // pathname e.g. "watch", "home", "admin", "admin/movies"
  let path = window.location.pathname.replace(/^\//, '') || 'home';

  // Parse query params from real search string e.g. ?reward=tamil-2025-00025 or ?tamil-2026-00001
  const params = {};
  const searchStr = window.location.search.replace(/^\?/, '').trim();

  if (searchStr) {
    if (searchStr.includes('=')) {
      const urlParams = new URLSearchParams(window.location.search);
      for (const [key, val] of urlParams.entries()) {
        params[key] = val;
      }
    } else {
      // Direct movie ID query parameter like ?tamil-2026-00001
      params.id = searchStr;
      params.reward = searchStr;
    }
  }

  // Safety protection: Unpack nested URL if passed in ?reward= (e.g. from external ad or bridge redirect)
  if (params.reward && (params.reward.startsWith('http://') || params.reward.startsWith('https://') || params.reward.startsWith('/'))) {
    try {
      const fullUrl = params.reward.startsWith('http') ? new URL(params.reward) : new URL(params.reward, window.location.origin);
      let nestedPath = fullUrl.pathname.replace(/^\//, '') || 'home';
      const nestedParams = Object.fromEntries(fullUrl.searchParams.entries());
      return { path: nestedPath, params: nestedParams };
    } catch (e) {}
  }

  return { path, params };
}

export default function Router() {
  const [route, setRoute] = useState(parseLocation);

  const navigateTo = (newPath) => {
    let cleanPath = newPath.replace(/^\//, '');
    window.history.pushState(null, '', `/${cleanPath}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  useEffect(() => {
    const handlePopState = () => {
      setRoute(parseLocation());
      window.scrollTo(0, 0);
    };

    window.addEventListener('popstate', handlePopState);
    setRoute(parseLocation());

    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const path = route.path.toLowerCase();

  // Admin Route Protection Guard
  if (path.startsWith('admin')) {
    const isLogin = path === 'admin/login' || path === 'admin-login';
    const isAuthed = authService.isAuthenticated();

    let adminView;
    if (!isAuthed && !isLogin) {
      adminView = <LoginPage navigateTo={navigateTo} />;
    } else if (isLogin) {
      adminView = isAuthed ? <DashboardPage navigateTo={navigateTo} /> : <LoginPage navigateTo={navigateTo} />;
    } else if (path === 'admin' || path === 'admin/dashboard') {
      adminView = <DashboardPage navigateTo={navigateTo} />;
    } else if (path === 'admin/slides') {
      adminView = <SlidesPage navigateTo={navigateTo} />;
    } else if (path === 'admin/uploads' || path === 'admin/upload' || path === 'admin/file-manager' || path === 'admin/files') {
      adminView = <FileManagerPage navigateTo={navigateTo} />;
    } else if (path === 'admin/ads' || path === 'admin/player-ads') {
      adminView = <PlayerAdsPage navigateTo={navigateTo} />;
    } else if (path === 'admin/settings' || path === 'admin/setting') {
      adminView = <SettingsPage currentRoute={path} navigateTo={navigateTo} />;
    } else if (path.startsWith('admin/movies')) {
      const parts = path.split('/');
      adminView = <MoviesPage navigateTo={navigateTo} initialType={parts[2] || ''} initialYear={parts[3] || ''} />;
    } else {
      adminView = <DashboardPage navigateTo={navigateTo} />;
    }

    return <Suspense fallback={<RouteFallback />}>{adminView}</Suspense>;
  }

  // Public Web App Views Switch (HomeView eager for instant first paint)
  if (path === 'home') {
    return <HomeView />;
  }

  let view;
  switch (path) {
    case 'watch':
    case 'watch-movie':
    case 'watch-movie.html':
      view = <WatchView movieId={route.params.reward || route.params.id} type={route.params.type} year={route.params.year} />;
      break;
    case 'watch-series':
    case 'watch-series.html':
      view = <WatchSeriesView seriesId={route.params.reward || route.params.id} />;
      break;
    case 'watch-anime':
    case 'watch-anime.html':
      view = <WatchAnimeView animeId={route.params.reward || route.params.id} />;
      break;
    case 'anime':
    case 'anime-list':
    case 'anime.html':
      view = <AnimeListView initialFilter={route.params.filter || 'all'} />;
      break;
    case 'player':
    case 'play':
      view = (
        <PlayerView
          movieId={route.params.id || route.params.reward}
          episodeId={route.params.ep || route.params.episodeId}
          initialQuality={route.params.quality || 'auto'}
          initialTime={route.params.t ? parseFloat(route.params.t) : 0}
          rewardGranted={route.params.reward_granted === '1' || route.params.reward_granted === 'true'}
        />
      );
      break;
    case 'search':
      view = <SearchView query={route.params.q} />;
      break;
    case 'years':
      view = <YearsView />;
      break;
    case 'list':
      view = (route.params.type || '').toLowerCase().trim() === 'anime'
        ? <AnimeListView initialFilter={route.params.filter || 'all'} />
        : <ListView type={route.params.type} year={route.params.year} />;
      break;
    case 'filter':
      view = <SearchView />;
      break;
    case 'favorites':
      view = <FavoritesView />;
      break;
    case 'history':
      view = <HistoryView />;
      break;
    case 'setting':
      view = <SettingsView />;
      break;
    case 'feedback':
      view = <FeedbackView />;
      break;
    case 'about':
      view = <AboutView />;
      break;
    default:
      return <HomeView />;
  }

  return <Suspense fallback={<RouteFallback />}>{view}</Suspense>;
}
