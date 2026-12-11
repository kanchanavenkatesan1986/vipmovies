import React, { useState, useEffect } from 'react';
import { useApp } from './AppContext';
import Router from './components/Router';
import MovieUnlockModal from './components/MovieUnlockModal';
import './main.css';

export default function App() {

  const { isLoading, error } = useApp();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [currentPath, setCurrentPath] = useState('home');
  const [downloadToast, setDownloadToast] = useState(null);

  // Track active page path for bottom-nav styling
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname.replace(/^\//, '') || 'home';
      setCurrentPath(path);
    };

    window.addEventListener('popstate', handlePopState);
    handlePopState();

    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  // Lock body scroll when drawer is open
  useEffect(() => {
    if (isDrawerOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
  }, [isDrawerOpen]);

  // Handle Escape key to close drawer
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const openDrawer = () => setIsDrawerOpen(true);
  const closeDrawer = () => setIsDrawerOpen(false);

  const switchNav = (e, path) => {
    if (e) e.preventDefault();
    if (currentPath === path) return;
    setCurrentPath(path);
    window.history.pushState(null, '', `/${path}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const navigateTo = (path) => {
    switchNav(null, path);
    closeDrawer();
  };

  const openDownloadManager = (e) => {
    closeDrawer();

    if (navigator.vibrate) {
      try {
        navigator.vibrate(40);
      } catch (err) {}
    }

    // 1. Direct Android WebView JS Bridge
    if (window.AndroidBridge && typeof window.AndroidBridge.openDownloadManager === 'function') {
      if (e && e.preventDefault) e.preventDefault();
      window.AndroidBridge.openDownloadManager();
      return;
    }

    // 2. Custom Scheme: Intercepted by UrlRouter.java in Android WebView
    try {
      window.location.href = 'app://downloads';
    } catch (err) {
      console.warn('Custom scheme trigger:', err);
    }

    // 3. User feedback for browser preview / non-webview environments
    if (!window.AndroidBridge) {
      setDownloadToast('Opening Native Download Manager (app://downloads)...');
      setTimeout(() => setDownloadToast(null), 3200);
    }
  };

  if (isLoading) {
    return (
      <div className="main" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>
        <div className="skeleton-card" style={{ width: '80%', height: '300px' }}></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="main" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', padding: '20px', textAlign: 'center' }}>
        <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: '48px', color: 'var(--accent)', marginBottom: '16px' }}></i>
        <h2>Failed to Load App Data</h2>
        <p style={{ color: 'var(--text-secondary)', margin: '12px 0 24px 0' }}>{error.message || 'Check your internet connection.'}</p>
        <button 
          onClick={() => window.location.reload()} 
          style={{ background: 'var(--accent)', color: '#000', border: 'none', padding: '10px 20px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}
        >
          Retry
        </button>
      </div>
    );
  }

  const isAdminPage = currentPath.toLowerCase().startsWith('admin');
  const isPlayerPage = currentPath === 'player' || currentPath === 'play';

  if (isAdminPage || isPlayerPage) {
    return <Router />;
  }

  return (
    <div className="main">
      {/* Navigation Drawer (Overlay) */}
      <div id="myNav" className={`overlay ${isDrawerOpen ? 'active' : ''}`}>
        <img 
          src="/m-image/Close icon.png" 
          className="close" 
          onClick={closeDrawer} 
          alt="Close Menu" 
          style={{ cursor: 'pointer' }}
        />
        <img src="/m-image/VIP Movies.jpg" className="navimg" alt="VIP Movies" />

        <div className="nav-menu">
          <a onClick={() => navigateTo('home')} className={`nav-link ${currentPath === 'home' ? 'active' : ''}`} style={{ cursor: 'pointer' }}>
            <i className="fa-solid fa-house"></i> Home
          </a>
          <a onClick={() => navigateTo('anime')} className={`nav-link ${currentPath === 'anime' || currentPath === 'anime-list' ? 'active' : ''}`} style={{ cursor: 'pointer' }}>
            <i className="fa-solid fa-dragon" style={{ color: '#10b981' }}></i> Tamil Anime
          </a>
          <a 
            href="app://downloads" 
            onClick={openDownloadManager} 
            className="nav-link nav-download-link" 
            style={{ cursor: 'pointer' }}
          >
            <i className="fa-solid fa-download nav-download-icon"></i>
            <span className="nav-download-text">Downloads</span>
          </a>
          <a onClick={() => navigateTo('favorites')} className={`nav-link ${currentPath === 'favorites' ? 'active' : ''}`} style={{ cursor: 'pointer' }}>
            <i className="fa-solid fa-heart"></i> Favorites
          </a>
          <a onClick={() => navigateTo('setting')} className={`nav-link ${currentPath === 'setting' ? 'active' : ''}`} style={{ cursor: 'pointer' }}>
            <i className="fa-solid fa-gear"></i> Setting
          </a>
          <a onClick={() => navigateTo('feedback')} className={`nav-link ${currentPath === 'feedback' ? 'active' : ''}`} style={{ cursor: 'pointer' }}>
            <i className="fa-solid fa-comment-dots"></i> Feedback
          </a>
          <a onClick={() => navigateTo('about')} className={`nav-link ${currentPath === 'about' ? 'active' : ''}`} style={{ cursor: 'pointer' }}>
            <i className="fa-solid fa-circle-info"></i> About
          </a>
        </div>
      </div>

      {/* Header */}
      <div className="header">
        <img 
          src="/m-image/Menu icon.png" 
          className="menu" 
          onClick={openDrawer} 
          alt="Menu" 
          style={{ cursor: 'pointer' }}
        />
        <img 
          src="/m-image/Vip Title.png" 
          className="title" 
          alt="VIP Movies Logo" 
          onClick={(e) => switchNav(e, 'home')}
          style={{ cursor: 'pointer' }}
        />
        <div className="header-right-actions">
          <a
            href="/anime"
            onClick={(e) => switchNav(e, 'anime')}
            className={`header-anime-pill${currentPath === 'anime' || currentPath === 'anime-list' ? ' active' : ''}`}
            title="Tamil Anime Grid"
          >
            <i className="fa-solid fa-dragon"></i>
            <span>Anime</span>
          </a>
          <a href="/search" onClick={(e) => switchNav(e, 'search')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <img src="/m-image/Search icon.png" className="search" alt="Search" />
          </a>
        </div>
      </div>

      {/* Main View Router */}
      <Router />

      {/* Policy Compliant Movie Unlock Modal */}
      <MovieUnlockModal />

      {/* Bottom Navigation Bar */}
      <div className="bottom-nav">
        <a href="/home" onClick={(e) => switchNav(e, 'home')} className={`bottom-nav-item ${currentPath === 'home' || currentPath === 'list' ? 'active' : ''}`}>
          <i className="fa-solid fa-house"></i>
          <span>Home</span>
        </a>
        <a href="/search" onClick={(e) => switchNav(e, 'search')} className={`bottom-nav-item ${currentPath === 'search' ? 'active' : ''}`}>
          <i className="fa-solid fa-magnifying-glass"></i>
          <span>Search</span>
        </a>
        <a href="/years" onClick={(e) => switchNav(e, 'years')} className={`bottom-nav-item ${currentPath === 'years' ? 'active' : ''}`}>
          <i className="fa-solid fa-calendar-days"></i>
          <span>Years</span>
        </a>
        <a href="/history" onClick={(e) => switchNav(e, 'history')} className={`bottom-nav-item ${currentPath === 'history' ? 'active' : ''}`}>
          <i className="fa-solid fa-clock-rotate-left"></i>
          <span>History</span>
        </a>
        <a 
          href="app://downloads" 
          onClick={openDownloadManager} 
          className="bottom-nav-item bottom-nav-download"
          title="Downloads"
        >
          <i className="fa-solid fa-download bottom-download-icon"></i>
          <span>Downloads</span>
        </a>
      </div>

      {/* Native Download Trigger Toast */}
      {downloadToast && (
        <div className="native-download-toast">
          <i className="fa-solid fa-circle-check"></i>
          <span>{downloadToast}</span>
        </div>
      )}
    </div>
  );
}
