import React, { useState, useMemo } from 'react';
import { useApp } from '../AppContext';
import { isAnimeRecord } from '../utils/animeUtils';

function getImageUrl(movie) {
  if (!movie) return '';
  const img = movie.image || '';
  if (img.startsWith('http://') || img.startsWith('https://')) return img;
  const type = (movie.type || '').toLowerCase();
  const year = movie.year || '';
  if (img && type && year) return `/src/images/${type}/${year}/${img}`;
  return img;
}

export default function FavoritesView() {
  const { favorites, removeFromFavorites, clearAllFavorites, openMoviePreview, getWatchUrl } = useApp();
  const [filterTab, setFilterTab] = useState('all');

  const hasFavorites = favorites && favorites.length > 0;
  const filteredFavorites = useMemo(() => {
    if (!hasFavorites) return [];
    if (filterTab === 'anime') return favorites.filter(isAnimeRecord);
    if (filterTab === 'movies') return favorites.filter(item => !isAnimeRecord(item));
    return favorites;
  }, [favorites, hasFavorites, filterTab]);

  return (
    <>
      {/* Hero Banner */}
      <div className="page-hero">
        <h1><i className="fa-solid fa-heart"></i> My Favorites</h1>
        <p>Your saved movies &amp; Tamil anime, always available offline</p>
      </div>

      {/* Actions Row */}
      <div className="fav-actions">
        {hasFavorites && (
          <div className="anime-mini-tabs">
            {[
              { key: 'all', label: 'All' },
              { key: 'movies', label: 'Movies' },
              { key: 'anime', label: 'Anime' }
            ].map(t => (
              <button
                key={t.key}
                type="button"
                className={`anime-mini-tab-btn${filterTab === t.key ? ' active' : ''}`}
                onClick={() => setFilterTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        {hasFavorites && (
          <button className="btn-clear" onClick={clearAllFavorites}>
            <i className="fa-solid fa-trash-can"></i> Clear All
          </button>
        )}
      </div>

      {/* Result Count */}
      {hasFavorites && (
        <div id="resultCount" className="result-count" style={{ display: 'inline-block' }}>
          {filteredFavorites.length} Saved
        </div>
      )}

      {/* Movies Grid */}
      {hasFavorites ? (
        <div id="favGrid" className="movies-grid">
          {filteredFavorites.map(fav => {
            const movie = fav;
            const isComingSoon = (movie.status || '').toLowerCase() === 'coming soon';
            const movieType = (movie.type || '').toLowerCase();
            const isAnime = isAnimeRecord(movie);
            return (
              <div key={fav.movieId} className="fav-card-wrapper">
                <a
                  href={getWatchUrl ? getWatchUrl(movie) : `/watch?reward=${fav.movieId}`}
                  onClick={(e) => { e.preventDefault(); openMoviePreview(movie); }}
                  className="list-card-link"
                  style={isComingSoon ? { opacity: '0.45', filter: 'grayscale(60%)' } : {}}
                >
                  <div className="list-card">
                    <div className="list-card-img-wrapper">
                      <img
                        className="list-card-img"
                        src={getImageUrl(movie)}
                        alt={movie.title || 'Movie'}
                        loading="lazy"
                      />
                      <span className="list-card-badge">{isAnime ? 'ANIME' : (movie.year || '-')}</span>
                      {isComingSoon && <span className="coming-soon-badge">Coming Soon</span>}
                    </div>
                    <div className="list-card-details">
                      <h3 className="list-card-title">{movie.title || 'Unknown'}</h3>
                      <p className="list-card-info">
                        {isAnime ? 'Tamil Anime' : (movieType ? movieType.charAt(0).toUpperCase() + movieType.slice(1) : '-')}
                      </p>
                    </div>
                  </div>
                </a>
                <button
                  className="fav-remove-btn"
                  title="Remove from Favorites"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    removeFromFavorites && removeFromFavorites(fav.movieId);
                  }}
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        /* Empty State */
        <div id="emptyState" className="empty-state" style={{ display: 'flex' }}>
          <i className="fa-regular fa-heart"></i>
          <h2>No Favorites Yet</h2>
          <p>Start adding movies to your favorites by tapping the ❤️ button on any movie page.</p>
          <a href="/home" onClick={(e) => { e.preventDefault(); window.history.pushState(null, '', '/home'); window.dispatchEvent(new PopStateEvent('popstate')); }}><i className="fa-solid fa-house"></i> Browse Movies</a>
        </div>
      )}
    </>
  );
}
