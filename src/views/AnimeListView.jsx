import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../AppContext';
import {
  isAnimeRecord,
  isPlayableEpisode,
  parseEpisodesList,
  resolveCatalogImage,
  getCatalogNumericOrder
} from '../utils/animeUtils';

const PAGE_SIZE = 20;

export default function AnimeListView({ initialFilter = 'all' }) {
  const { movies, history, openMoviePreview, getWatchUrl } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState(initialFilter || 'all'); // all | series | movie | continue
  const [availabilityFilter, setAvailabilityFilter] = useState('all'); // all | ready | soon
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [selectedYear, setSelectedYear] = useState('All');
  const [sortBy, setSortBy] = useState('latest'); // latest | ready | episodes | az
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setFormatFilter(initialFilter || 'all');
  }, [initialFilter]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, formatFilter, availabilityFilter, selectedGenre, selectedYear, sortBy]);

  const extractAnimeYear = (item) => {
    const match = String(item?.release || item?.year || '').match(/\b(19|20)\d{2}\b/);
    return match ? match[0] : String(item?.year || '').trim();
  };

  // All anime records from dedicated tamil_anime catalog
  const allAnime = useMemo(() => {
    return (movies || []).filter(isAnimeRecord);
  }, [movies]);

  // Aggregate available genres cleanly for simple filters
  const genresList = useMemo(() => {
    const gSet = new Set();
    allAnime.forEach(item => {
      String(item.category || '')
        .split(/[,/|]+/)
        .map(s => s.trim())
        .filter(s => s && s.toLowerCase() !== 'anime')
        .forEach(g => gSet.add(g));
    });
    return ['All', ...Array.from(gSet).sort((a, b) => a.localeCompare(b))];
  }, [allAnime]);

  // Aggregate release years for simple year filter
  const yearsList = useMemo(() => {
    const ySet = new Set();
    allAnime.forEach(item => {
      const yr = extractAnimeYear(item);
      if (yr) ySet.add(yr);
    });
    return ['All', ...Array.from(ySet).sort((a, b) => b.localeCompare(a))];
  }, [allAnime]);

  // Simple count of active filter options inside the filter drawer
  const activeFilterCount =
    (formatFilter !== 'all' ? 1 : 0) +
    (availabilityFilter !== 'all' ? 1 : 0) +
    (selectedGenre !== 'All' ? 1 : 0) +
    (selectedYear !== 'All' ? 1 : 0) +
    (sortBy !== 'latest' ? 1 : 0);

  // Continue watching IDs from history
  const historyIdSet = useMemo(() => {
    return new Set((history || []).map(h => String(h.movieId || h.id || '').trim()));
  }, [history]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
    formatFilter !== 'all' ||
    availabilityFilter !== 'all' ||
    selectedGenre !== 'All' ||
    selectedYear !== 'All' ||
    sortBy !== 'latest'
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    setFormatFilter('all');
    setAvailabilityFilter('all');
    setSelectedGenre('All');
    setSelectedYear('All');
    setSortBy('latest');
  };

  // Filter & Sort anime list
  const filteredAnime = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();

    const hasPlayableItem = (item) => {
      const eps = parseEpisodesList(item);
      const isMovieFormat = item.contentType === 'movie' && eps.length === 0;
      return isMovieFormat
        ? Boolean(item.p1080 || item.p720 || item.p360)
        : eps.some(isPlayableEpisode);
    };

    const list = allAnime.filter(item => {
      const eps = parseEpisodesList(item);
      const isMovieFormat = item.contentType === 'movie' && eps.length === 0;
      const isComingSoon = String(item.status || '').toLowerCase().trim() === 'coming soon';
      const playable = !isComingSoon && hasPlayableItem(item);

      if (formatFilter === 'series' && isMovieFormat) return false;
      if (formatFilter === 'movie' && !isMovieFormat) return false;
      if (formatFilter === 'continue' && !historyIdSet.has(String(item.id || item.movieId || '').trim())) {
        return false;
      }

      if (availabilityFilter === 'ready' && !playable) return false;
      if (availabilityFilter === 'soon' && playable) return false;

      if (selectedGenre !== 'All') {
        const catStr = String(item.category || '').toLowerCase();
        if (!catStr.includes(selectedGenre.toLowerCase())) return false;
      }

      if (selectedYear !== 'All' && extractAnimeYear(item) !== selectedYear) {
        return false;
      }

      if (term) {
        const matchTitle = String(item.title || '').toLowerCase().includes(term);
        const matchGenre = String(item.category || '').toLowerCase().includes(term);
        const matchStory = String(item.story || '').toLowerCase().includes(term);
        if (!matchTitle && !matchGenre && !matchStory) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      const aComing = String(a.status || '').toLowerCase() === 'coming soon' ? 1 : 0;
      const bComing = String(b.status || '').toLowerCase() === 'coming soon' ? 1 : 0;
      if (aComing !== bComing) return aComing - bComing;

      if (sortBy === 'ready') {
        const aReady = hasPlayableItem(a) ? 1 : 0;
        const bReady = hasPlayableItem(b) ? 1 : 0;
        if (bReady !== aReady) return bReady - aReady;
      } else if (sortBy === 'episodes') {
        const diff = parseEpisodesList(b).length - parseEpisodesList(a).length;
        if (diff !== 0) return diff;
      } else if (sortBy === 'az') {
        return String(a.title || '').localeCompare(String(b.title || ''));
      }
      return getCatalogNumericOrder(b.id) - getCatalogNumericOrder(a.id);
    });
  }, [allAnime, searchQuery, formatFilter, availabilityFilter, selectedGenre, selectedYear, sortBy, historyIdSet]);

  const totalItems = filteredAnime.length;
  const totalPages = Math.ceil(totalItems / PAGE_SIZE);
  const safePage = Math.min(page, Math.max(1, totalPages));
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const endIndex = Math.min(startIndex + PAGE_SIZE, totalItems);
  const pageAnime = filteredAnime.slice(startIndex, endIndex);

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
        numberBtns.push(<span key={`dots-${i}`} className="pag-dots">...</span>);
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
          <div className="pag-count">Showing {startIndex + 1} to {endIndex} of {totalItems} Anime</div>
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
    <div className="anime-list-container" style={{ width: '100%' }}>
      {/* Simple Compact Anime Header */}
      <div className="anime-simple-header">
        <div className="anime-simple-title-row">
          <h1 className="anime-simple-title">
            <i className="fa-solid fa-dragon"></i> Tamil Anime
          </h1>
          <span className="anime-simple-count">{filteredAnime.length}</span>
        </div>
        <div className="anime-simple-header-actions">
          <button
            type="button"
            className={`anime-filter-toggle-btn${showFilters || activeFilterCount > 0 ? ' active' : ''}`}
            onClick={() => setShowFilters(v => !v)}
          >
            <i className="fa-solid fa-sliders"></i>
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="anime-filter-toggle-badge">{activeFilterCount}</span>
            )}
          </button>
          <a
            href="/home"
            onClick={(e) => {
              e.preventDefault();
              window.history.pushState(null, '', '/home');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
            className="list-back-btn anime-simple-back"
          >
            <i className="fa-solid fa-arrow-left"></i> Back
          </a>
        </div>
      </div>

      {/* Collapsible Filter Options Panel */}
      {showFilters && (
      <div className="anime-simple-filter-panel">
        <div className="anime-filter-toolbar">
          <div className="anime-search-box">
            <i className="fa-solid fa-magnifying-glass"></i>
            <input
              type="text"
              placeholder="Search anime title or genre..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear filter">
                <i className="fa-solid fa-xmark"></i>
              </button>
            )}
          </div>

          <div className="anime-filter-selects">
            <div className="anime-select-wrap tone-emerald">
              <i className="fa-solid fa-signal anime-select-icon"></i>
              <select
                className="anime-sort-select"
                value={availabilityFilter}
                onChange={(e) => setAvailabilityFilter(e.target.value)}
                aria-label="Filter Availability"
              >
                <option value="all">All Status</option>
                <option value="ready">Watch Now</option>
                <option value="soon">Coming Soon</option>
              </select>
            </div>

            <div className="anime-select-wrap tone-purple">
              <i className="fa-solid fa-tags anime-select-icon"></i>
              <select
                className="anime-sort-select"
                value={selectedGenre}
                onChange={(e) => setSelectedGenre(e.target.value)}
                aria-label="Filter Genre"
              >
                {genresList.map(genre => (
                  <option key={genre} value={genre}>
                    {genre === 'All' ? 'All Genres' : genre}
                  </option>
                ))}
              </select>
            </div>

            <div className="anime-select-wrap tone-sky">
              <i className="fa-regular fa-calendar anime-select-icon"></i>
              <select
                className="anime-sort-select"
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                aria-label="Filter Year"
              >
                {yearsList.map(yr => (
                  <option key={yr} value={yr}>
                    {yr === 'All' ? 'All Years' : yr}
                  </option>
                ))}
              </select>
            </div>

            <div className="anime-select-wrap tone-amber">
              <i className="fa-solid fa-arrow-up-wide-short anime-select-icon"></i>
              <select
                className="anime-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort Tamil Anime"
              >
                <option value="latest">Latest Added</option>
                <option value="ready">Ready First</option>
                <option value="episodes">Most Episodes</option>
                <option value="az">Title A - Z</option>
              </select>
            </div>
          </div>
        </div>

        <div className="anime-format-row">
          <div className="anime-format-pills">
            {[
              { key: 'all', label: 'All Anime', icon: 'fa-layer-group', tone: 'tone-emerald' },
              { key: 'series', label: 'Series', icon: 'fa-tv', tone: 'tone-sky' },
              { key: 'movie', label: 'Movies', icon: 'fa-film', tone: 'tone-purple' },
              { key: 'continue', label: 'My Watched', icon: 'fa-clock-rotate-left', tone: 'tone-amber' }
            ].map(tab => (
              <button
                key={tab.key}
                type="button"
                className={`anime-pill-btn ${tab.tone}${formatFilter === tab.key ? ' active' : ''}`}
                onClick={() => setFormatFilter(tab.key)}
              >
                <span className="anime-pill-symbol">
                  <i className={`fa-solid ${tab.icon}`}></i>
                </span>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="anime-filter-status-right">
            <span className="anime-filter-count">
              {filteredAnime.length} Anime
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                className="anime-filter-reset-btn"
                onClick={handleResetFilters}
              >
                <i className="fa-solid fa-rotate-left"></i> Reset
              </button>
            )}
          </div>
        </div>
      </div>
      )}

      {renderPagination()}

      {/* Responsive Grid View */}
      {totalItems > 0 ? (
        <div id="animeListGrid" className="anime-grid-view">
          {pageAnime.map(anime => {
            const isComingSoon = String(anime.status || '').toLowerCase().trim() === 'coming soon';
            const eps = parseEpisodesList(anime);
            const isSeries = anime.contentType === 'series' || eps.length > 0;
            const readyEps = eps.filter(isPlayableEpisode).length;
            const hasMovieFile = Boolean(anime.p1080 || anime.p720 || anime.p360);
            const hasPlayableContent = isSeries ? readyEps > 0 : hasMovieFile;
            const epBadgeText = isSeries
              ? (readyEps === 0 && eps.length > 0 ? `0/${eps.length} Soon` : (readyEps < eps.length ? `${readyEps}/${eps.length} Eps` : `${eps.length} Eps`))
              : (hasMovieFile ? 'Movie HD' : 'Soon');

            return (
              <a
                key={anime.id}
                href={getWatchUrl ? getWatchUrl(anime) : `/watch-anime.html?id=${encodeURIComponent(anime.id)}`}
                onClick={(e) => {
                  e.preventDefault();
                  openMoviePreview(anime);
                }}
                className="list-card-link anime-grid-link"
              >
                <div className={`anime-grid-card${isComingSoon ? ' coming-soon' : ''}`}>
                  <div className="anime-grid-img-wrapper">
                    <img
                      className="anime-grid-img"
                      src={resolveCatalogImage(anime)}
                      alt={anime.title}
                      loading="lazy"
                    />
                    <span className={`anime-card-ep-badge${!hasPlayableContent && !isComingSoon ? ' coming-badge' : ''}`}>
                      <i className={`fa-solid ${isSeries ? 'fa-layer-group' : 'fa-film'}`}></i>
                      <span>{epBadgeText}</span>
                    </span>
                    <div className="movie-card-overlay">
                      <div className="movie-card-play-btn">
                        <i className="fa-solid fa-play"></i>
                      </div>
                    </div>
                    {isComingSoon && <span className="coming-soon-badge">Coming Soon</span>}
                  </div>
                  <div className="anime-grid-details">
                    <div className="anime-grid-header">
                      <h3 className="anime-grid-title">{anime.title}</h3>
                      <span className="anime-grid-year">{anime.year || '2026'}</span>
                    </div>
                    <p className="anime-grid-info">{anime.category || 'Tamil Anime'}</p>
                    <p className="anime-grid-info">{anime.language || 'Tamil'}</p>
                    <div className={`anime-grid-cta${!hasPlayableContent ? ' soon' : ''}`}>
                      {isComingSoon ? (
                        <><i className="fa-solid fa-lock"></i><span>Coming Soon</span></>
                      ) : hasPlayableContent ? (
                        <><i className="fa-solid fa-circle-play"></i><span>Watch Anime</span><i className="fa-solid fa-arrow-right"></i></>
                      ) : (
                        <><i className="fa-regular fa-clock"></i><span>Episodes Soon</span><i className="fa-solid fa-arrow-right"></i></>
                      )}
                    </div>
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      ) : (
        <div className="not-box" style={{ display: 'flex' }}>
          <i className="fa-solid fa-dragon" style={{ fontSize: '38px', color: '#10b981', marginBottom: '14px' }}></i>
          <h1 className="note" style={{ lineHeight: '1.6' }}>
            {allAnime.length === 0
              ? 'Tamil Anime collection is syncing — check back shortly!'
              : 'No matching Tamil Anime found for this filter.'}
          </h1>
        </div>
      )}

      {renderPagination()}
    </div>
  );
}

