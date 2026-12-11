import React, { useState, useEffect } from 'react';
import HomeView from '../views/HomeView';
import WatchView from '../views/WatchView';
import WatchMovieView from '../views/WatchMovieView';
import WatchSeriesView from '../views/WatchSeriesView';
import AnimeListView from '../views/AnimeListView';
import WatchAnimeView from '../views/WatchAnimeView';
import PlayerView from '../views/PlayerView';
import SearchView from '../views/SearchView';
import YearsView from '../views/YearsView';
import ListView from '../views/ListView';
import FavoritesView from '../views/FavoritesView';
import HistoryView from '../views/HistoryView';
import SettingsView from '../views/SettingsView';
import FeedbackView from '../views/FeedbackView';
import AboutView from '../views/AboutView';

// Admin CMS Imports
import LoginPage from '../admin/pages/LoginPage';
import DashboardPage from '../admin/pages/DashboardPage';
import MoviesPage from '../admin/pages/MoviesPage';
import SlidesPage from '../admin/pages/SlidesPage';
import FileManagerPage from '../admin/pages/FileManagerPage';
import PlayerAdsPage from '../admin/pages/PlayerAdsPage';
import SettingsPage from '../admin/pages/SettingsPage';
import { authService } from '../admin/services/authService';
import '../admin/styles/admin.css';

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

    // Run once on mount to handle direct loads / refreshes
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

    if (!isAuthed && !isLogin) {
      return <LoginPage navigateTo={navigateTo} />;
    }

    if (isLogin) {
      if (isAuthed) {
        return <DashboardPage navigateTo={navigateTo} />;
      }
      return <LoginPage navigateTo={navigateTo} />;
    }

    if (path === 'admin' || path === 'admin/dashboard') {
      return <DashboardPage navigateTo={navigateTo} />;
    }

    if (path === 'admin/slides') {
      return <SlidesPage navigateTo={navigateTo} />;
    }

    if (path === 'admin/uploads' || path === 'admin/upload') {
      return <FileManagerPage navigateTo={navigateTo} />;
    }

    if (path === 'admin/file-manager' || path === 'admin/files') {
      return <FileManagerPage navigateTo={navigateTo} />;
    }

    if (path === 'admin/ads' || path === 'admin/player-ads') {
      return <PlayerAdsPage navigateTo={navigateTo} />;
    }

    if (path === 'admin/settings' || path === 'admin/setting') {
      return <SettingsPage currentRoute={path} navigateTo={navigateTo} />;
    }

    if (path.startsWith('admin/movies')) {
      const parts = path.split('/');
      const type = parts[2] || '';
      const year = parts[3] || '';
      return <MoviesPage navigateTo={navigateTo} initialType={type} initialYear={year} />;
    }

    return <DashboardPage navigateTo={navigateTo} />;
  }

  // Public Web App Views Switch
  switch (path) {
    case 'home':
      return <HomeView />;
    case 'watch':
    case 'watch-movie':
    case 'watch-movie.html':
      return <WatchMovieView movieId={route.params.reward || route.params.id} type={route.params.type} year={route.params.year} />;
    case 'watch-series':
    case 'watch-series.html':
      return <WatchSeriesView seriesId={route.params.reward || route.params.id} />;
    case 'watch-anime':
    case 'watch-anime.html':
      return <WatchAnimeView animeId={route.params.reward || route.params.id} />;
    case 'anime':
    case 'anime-list':
    case 'anime.html':
      return <AnimeListView initialFilter={route.params.filter || 'all'} />;
    case 'player':
    case 'play':
      return (
        <PlayerView
          movieId={route.params.id || route.params.reward}
          episodeId={route.params.ep || route.params.episodeId}
          initialQuality={route.params.quality || 'auto'}
          initialTime={route.params.t ? parseFloat(route.params.t) : 0}
          rewardGranted={route.params.reward_granted === '1' || route.params.reward_granted === 'true'}
        />
      );
    case 'search':
      return <SearchView query={route.params.q} />;
    case 'years':
      return <YearsView />;
    case 'list':
      if ((route.params.type || '').toLowerCase().trim() === 'anime') {
        return <AnimeListView initialFilter={route.params.filter || 'all'} />;
      }
      return <ListView type={route.params.type} year={route.params.year} />;
    case 'filter':
      return <SearchView />;
    case 'favorites':
      return <FavoritesView />;
    case 'history':
      return <HistoryView />;
    case 'setting':
      return <SettingsView />;
    case 'feedback':
      return <FeedbackView />;
    case 'about':
      return <AboutView />;
    default:
      return <HomeView />;
  }
}
