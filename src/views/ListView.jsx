import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../AppContext';
import {
  getPremiereScheduleInfo,
  hasPlayableMovieFiles,
  isPlayableVideoUrl
} from '../utils/comingSoonUtils';
import {
  parseEpisodesList,
  isPlayableEpisode,
  getCatalogNumericOrder
} from '../utils/animeUtils';

const PAGE_SIZE = 20;

function getImageUrl(movie) {
  if (!movie) return '';
  const img = movie.image || '';
  if (img.startsWith('http://') || img.startsWith('https://')) return img;
  const type = (movie.type || '').toLowerCase();
  const year = movie.year || '';
  if (img && type && year) return `/src/images/${type}/${year}/${img}`;
  return img;
}

function isPlayableSeriesEp(ep) {
  return Boolean(
    isPlayableEpisode(ep) ||
    isPlayableVideoUrl(ep?.p360 || ep?.p460 || ep?.p720 || ep?.p1080)
  );
}

export default function ListView({ type = '', year = '' }) {
  const { movies, openMoviePreview, getWatchUrl } = useApp();
  const [page, setPage] = useState(1);

  const normType = type.toLowerCase().trim();
  const normYear = year.trim();

  useEffect(() => {
    setPage(1);
  }, [normType, normYear]);

  // Filter movies matching type and year, then sort active/openable premieres first and highest ID first
  const sortedMovies = useMemo(() => {
    const filtered = (movies || []).filter(m => {
      const matchType = !normType || String(m.type || '').toLowerCase().trim() === normType;
      const matchYear = !normYear || String(m.year || '').trim() === normYear;
      return matchType && matchYear;
    });

    return [...filtered].sort((a, b) => {
      const aComing = getPremiereScheduleInfo(a).isStandardLockedComingSoon ? 1 : 0;
      const bComing = getPremiereScheduleInfo(b).isStandardLockedComingSoon ? 1 : 0;
      if (aComing !== bComing) {
        return aComing - bComing;
      }
      return getCatalogNumericOrder(b.id) - getCatalogNumericOrder(a.id);
    });
  }, [movies, normType, normYear]);

  const totalMovies = sortedMovies.length;
  const totalPages = Math.ceil(totalMovies / PAGE_SIZE);
  const safePage = Math.min(page, Math.max(1, totalPages));
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const endIndex = Math.min(startIndex + PAGE_SIZE, totalMovies);
  const pageMovies = sortedMovies.slice(startIndex, endIndex);

  const capType = normType ? normType.charAt(0).toUpperCase() + normType.slice(1) : '';
  let pageTitle = 'Movies Collection';
  if (normType === 'anime') {
    pageTitle = normYear ? `${normYear} Tamil Anime` : 'Tamil Anime Collection';
  } else if (normType && normYear) {
    pageTitle = `${normYear} ${capType} Movies`;
  } else if (normType) {
    pageTitle = `${capType} Movies`;
  } else if (normYear) {
    pageTitle = `${normYear} Movies & Series`;
  }

  const goToPage = (p) => {
    if (p >= 1 && p <= totalPages) {
      setPage(p);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const renderPagination = () => {
    if (totalPages <= 1) return null;

    const range = 1;
    const numberBtns = [];
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || (i >= safePage - range && i <= safePage + range)) {
        numberBtns.push(
          <button
            key={i}
            className={`pag-num-btn${i === safePage ? ' active' : ''}`}
            onClick={() => i !== safePage && goToPage(i)}
          >
            {i}
          </button>
        );
      } else if (i === safePage - range - 1 || i === safePage + range + 1) {
        numberBtns.push(
          <span key={`dots-${i}`} className="pag-dots">...</span>
        );
      }
    }

    return (
      <div className="pagination-bar">
        <button
          className={`pag-btn prev-btn${safePage === 1 ? ' disabled' : ''}`}
          disabled={safePage === 1}
          onClick={() => goToPage(safePage - 1)}
        >
          <i className="fa-solid fa-chevron-left"></i>
        </button>
        <div className="pag-middle">
          <div className="pag-count">Showing {startIndex + 1} to {endIndex} of {totalMovies} Movies</div>
          <div className="pag-numbers">{numberBtns}</div>
        </div>
        <button
          className={`pag-btn next-btn${safePage === totalPages ? ' disabled' : ''}`}
          disabled={safePage === totalPages}
          onClick={() => goToPage(safePage + 1)}
        >
          <i className="fa-solid fa-chevron-right"></i>
        </button>
      </div>
    );
  };

  return (
    <div className="list-view-container anime-list-container" style={{ width: '100%' }}>
      {/* Clean Section Header */}
      <div className="list-header">
        <span id="listTitle">{pageTitle}</span>
        <a
          href="/home"
          onClick={(e) => {
            e.preventDefault();
            window.history.pushState(null, '', '/home');
            window.dispatchEvent(new PopStateEvent('popstate'));
          }}
          className="list-back-btn"
        >
          <i className="fa-solid fa-arrow-left"></i> Back to Home
        </a>
      </div>

      {/* Top Pagination */}
      {renderPagination()}

      {/* Movie Listing Portrait Grid Card View */}
      {totalMovies > 0 ? (
        <div id="movieList" className="anime-grid-view">
          {pageMovies.map(movie => {
            const scheduleInfo = getPremiereScheduleInfo(movie);
            const isComingSoon = scheduleInfo.isStandardLockedComingSoon;
            const isScheduledPreview = scheduleInfo.isScheduledPreview;
            const eps = parseEpisodesList(movie);
            const isSeries = String(movie.contentType || '').toLowerCase().trim() === 'series' || eps.length > 0;
            const hasPlayableContent = isSeries
              ? (eps.some(isPlayableSeriesEp) || hasPlayableMovieFiles(movie))
              : hasPlayableMovieFiles(movie);

            const displayType = (movie.type || type || '').toLowerCase();
            const normalizedDisplayType = displayType ? (displayType.charAt(0).toUpperCase() + displayType.slice(1)) : 'VIP';
            const topBadgeText = isSeries
              ? (eps.length > 0 ? `${eps.length} Eps` : 'Series')
              : (isScheduledPreview ? (scheduleInfo.timeText || '5:00 PM') : (hasPlayableContent ? 'Movie HD' : 'Soon'));

            return (
              <a
                key={movie.id}
                href={getWatchUrl ? getWatchUrl(movie) : `/watch?reward=${movie.id}`}
                onClick={(e) => { e.preventDefault(); openMoviePreview(movie); }}
                className="list-card-link anime-grid-link"
              >
                <div className={`anime-grid-card movies-grid-card${isComingSoon ? ' coming-soon' : ''}`}>
                  <div className="anime-grid-img-wrapper">
                    <img
                      className="anime-grid-img"
                      src={getImageUrl(movie)}
                      alt={movie.title}
                      loading="lazy"
                    />
                    <span className={`anime-card-ep-badge${!hasPlayableContent && !isComingSoon && !isScheduledPreview ? ' coming-badge' : ''}`}>
                      <i className={`fa-solid ${isSeries ? 'fa-layer-group' : (isScheduledPreview ? 'fa-clock' : 'fa-film')}`}></i>
                      <span>{topBadgeText}</span>
                    </span>
                    <div className="movie-card-overlay">
                      <div className="movie-card-play-btn">
                        <i className="fa-solid fa-play"></i>
                      </div>
                    </div>
                    {isComingSoon && <span className="coming-soon-badge">Coming Soon</span>}
                    {isScheduledPreview && (
                      <span className="coming-soon-badge premiere-red-list-badge">
                        {scheduleInfo.shortBadge}
                      </span>
                    )}
                  </div>
                  <div className="anime-grid-details">
                    <div className="anime-grid-header">
                      <h3 className="anime-grid-title">{movie.title}</h3>
                      <span className="anime-grid-year movies-grid-year">{movie.year || normYear || '2026'}</span>
                    </div>
                    <p className="anime-grid-info">{movie.category || `${normalizedDisplayType} Movies`}</p>
                    <p className="anime-grid-info">{movie.language || normalizedDisplayType}{movie.release ? ` • ${movie.release}` : ''}</p>
                    <div
                      className={`anime-grid-cta movies-grid-cta${isComingSoon || (!hasPlayableContent && !isScheduledPreview) ? ' soon' : ''}`}
                      style={isScheduledPreview ? { color: '#ff4242', fontWeight: 800 } : undefined}
                    >
                      {isComingSoon ? (
                        <><i className="fa-solid fa-lock"></i><span>Coming Soon</span></>
                      ) : isScheduledPreview ? (
                        <><i className="fa-solid fa-clock"></i><span>{scheduleInfo.timeText || '5:00 PM'} Today</span><i className="fa-solid fa-arrow-right"></i></>
                      ) : (
                        <><i className="fa-solid fa-circle-play"></i><span>{isSeries ? 'Watch Series' : 'Watch Movie'}</span><i className="fa-solid fa-arrow-right"></i></>
                      )}
                    </div>
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      ) : (
        <div id="comingSoon" className="not-box" style={{ display: 'flex' }}>
          <i className="fa-solid fa-hourglass-half" style={{ fontSize: '38px', color: 'var(--accent)', marginBottom: '16px' }}></i>
          <h1 className="note" style={{ lineHeight: '1.6' }}>Please Wait...<br />Coming Soon New Movies!</h1>
        </div>
      )}

      {/* Bottom Pagination */}
      {renderPagination()}
    </div>
  );
}
