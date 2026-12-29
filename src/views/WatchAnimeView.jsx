import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../AppContext';
import {
  fetchExactVideoSize,
  probeVideoDuration,
  parseSizeFromUrl,
  getDownloadUrl,
  resolveMediaUrl,
  getPosterFallbackUrl
} from '../utils/mediaUtils';
import {
  isPlayableEpisode,
  parseEpisodesList,
  resolveCatalogImage,
  getAnimeWatchSummary,
  isAnimeRecord
} from '../utils/animeUtils';
import WatchDetailsCard, { WatchTitleHeader } from '../components/WatchDetailsCard';

/**
 * Full-width 100% thumbnail episode card built specifically for Tamil Anime series.
 * Probes live R2 size & duration and surfaces per-episode watch progress.
 */
function AnimeEpisodeCard({ ep, anime, progress, isResumeTarget, onPlay }) {
  const [exactSize, setExactSize] = useState(() => parseSizeFromUrl(ep.clickurl));
  const [exactDuration, setExactDuration] = useState(() => ep.duration || '');

  useEffect(() => {
    let isMounted = true;
    const raw = ep.clickurl;
    if (!raw || !raw.trim() || raw.trim() === '#') return;
    const url = resolveMediaUrl(raw);
    if (!url || !url.startsWith('http')) return;

    fetchExactVideoSize(url).then((size) => {
      if (isMounted && size) setExactSize(size);
    });

    if (!ep.duration || ep.duration.trim() === '') {
      probeVideoDuration(url, ep.duration).then((dur) => {
        if (isMounted && dur) setExactDuration(dur);
      });
    }

    return () => {
      isMounted = false;
    };
  }, [ep.clickurl, ep.duration]);

  const hasClickUrl = isPlayableEpisode(ep);
  const epImgSrc = resolveCatalogImage(anime, ep.image);
  const progressPct = progress ? Math.round(progress.percentage) : 0;
  const isWatched = Boolean(progress?.isWatched);

  return (
    <div className={`anime-episode-card${isResumeTarget ? ' resume-active' : ''}${isWatched ? ' is-watched' : ''}${!hasClickUrl ? ' is-coming-soon' : ''}`}>
      {/* Full 100%-width episode image wrapper */}
      <div
        className={`anime-episode-thumb${hasClickUrl ? ' playable' : ' coming-soon'}`}
        onClick={() => hasClickUrl && onPlay(ep)}
      >
        {epImgSrc ? (
          <img
            src={epImgSrc}
            alt={ep.title}
            className="anime-episode-thumb-img"
            loading="lazy"
            onError={(e) => {
              const step = Number(e.target.dataset.fb || 0);
              const localEp = getPosterFallbackUrl(anime, ep.image);
              const r2Series = resolveCatalogImage(anime);
              const localSeries = getPosterFallbackUrl(anime);
              const candidates = [localEp, r2Series, localSeries].filter((u) => u && u !== e.target.src);
              if (candidates[step]) {
                e.target.dataset.fb = String(step + 1);
                e.target.src = candidates[step];
              } else {
                e.target.style.display = 'none';
              }
            }}
          />
        ) : (
          <div className="episode-thumb-placeholder">
            <i className="fa-solid fa-dragon"></i>
          </div>
        )}

        {hasClickUrl && (
          <div className="anime-ep-thumb-overlay">
            <div className="anime-ep-play-circle">
              <i className="fa-solid fa-play"></i>
            </div>
          </div>
        )}

        <span className="anime-ep-badge">
          EP {String(ep.episodeNumber).padStart(2, '0')}
        </span>

        {!hasClickUrl ? (
          <span className="anime-ep-coming-badge">
            <i className="fa-regular fa-clock"></i> Coming Soon
          </span>
        ) : (
          (exactDuration || ep.duration) && (
            <span className="anime-ep-dur-badge">
              <i className="fa-regular fa-clock"></i> {exactDuration || ep.duration}
            </span>
          )
        )}

        {hasClickUrl && isWatched && (
          <span className="anime-ep-watched-badge">
            <i className="fa-solid fa-check"></i> Watched
          </span>
        )}

        {hasClickUrl && progressPct > 0 && (
          <div className="anime-ep-progress-track">
            <div className="anime-ep-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        )}
      </div>

      {/* Right 30% Side Info & Actions */}
      <div className="anime-episode-side">
        <div className="anime-ep-side-top">
          <span className="episode-seq">
            Season {ep.seasonNumber || 1} &bull; Episode {ep.episodeNumber}
          </span>
          <h4 className="anime-ep-title">{ep.title || `Episode ${ep.episodeNumber}`}</h4>

          <div className="anime-ep-pills">
            <span className="episode-qual-pill">
              <i className="fa-solid fa-language"></i> {anime.language || 'Tamil'} HD
            </span>
            {hasClickUrl && exactSize && (
              <span className="quality-size-badge episode-size-pill">
                <i className="fa-solid fa-hard-drive"></i> {exactSize}
              </span>
            )}
          </div>
        </div>

        <div className="anime-ep-actions">
          {hasClickUrl ? (
            <>
              <button
                type="button"
                className="quality-btn-play p720 anime-ep-action-btn"
                title={`Watch Episode ${ep.episodeNumber}`}
                onClick={() => onPlay(ep)}
              >
                <i className="fa-solid fa-play"></i>
                <span>{progressPct > 2 && !isWatched ? 'Resume Ep' : 'Watch Ep'}</span>
              </button>

              <a
                className="quality-btn-down p720 anime-ep-action-btn"
                href={getDownloadUrl(ep.clickurl)}
                target="_blank"
                rel="noopener noreferrer"
                title={`Download Episode ${ep.episodeNumber}`}
              >
                <i className="fa-solid fa-download"></i>
                <span>Download</span>
              </a>
            </>
          ) : (
            <div className="anime-ep-coming-btn">
              <i className="fa-solid fa-hourglass-half"></i>
              <span>Coming Soon</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function WatchAnimeView({ animeId }) {
  const { movies, favorites, toggleFavorite, recordHistory, openMoviePreview, getWatchUrl } = useApp();

  const anime = useMemo(() => {
    if (!animeId || !movies || movies.length === 0) return null;
    const cleanId = String(animeId).trim();
    return movies.find(m => String(m.id || m.movieId).trim() === cleanId) || null;
  }, [animeId, movies]);

  const episodes = useMemo(() => parseEpisodesList(anime), [anime]);
  const isMovieAnime = anime && anime.contentType === 'movie' && episodes.length === 0;

  const seasons = useMemo(() => {
    const sSet = new Set(episodes.map(e => Number(e.seasonNumber) || 1));
    if (sSet.size === 0 && episodes.length > 0) sSet.add(1);
    return Array.from(sSet).sort((a, b) => a - b);
  }, [episodes]);

  const [selectedSeason, setSelectedSeason] = useState(() => seasons[0] || 1);
  const [epSearch, setEpSearch] = useState('');
  const [epSortAsc, setEpSortAsc] = useState(true);

  useEffect(() => {
    setSelectedSeason(seasons[0] || 1);
    setEpSearch('');
  }, [animeId]);

  useEffect(() => {
    if (selectedSeason !== 'all' && seasons.length > 0 && !seasons.includes(selectedSeason)) {
      setSelectedSeason(seasons[0]);
    }
  }, [seasons, selectedSeason]);

  const watchSummary = useMemo(() => getAnimeWatchSummary(anime, episodes), [anime, episodes]);

  const seasonEpisodes = useMemo(() => {
    const term = epSearch.trim().toLowerCase();
    const list = episodes.filter(e => {
      const sNum = Number(e.seasonNumber) || 1;
      if (selectedSeason !== 'all' && sNum !== selectedSeason) return false;
      if (!term) return true;
      const numStr = String(e.episodeNumber || '');
      const titleStr = String(e.title || '').toLowerCase();
      return numStr.includes(term) || titleStr.includes(term);
    });
    return [...list].sort((a, b) => {
      if (selectedSeason === 'all') {
        const sDiff = (Number(a.seasonNumber) || 1) - (Number(b.seasonNumber) || 1);
        if (sDiff !== 0) return epSortAsc ? sDiff : -sDiff;
      }
      const diff = (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0);
      return epSortAsc ? diff : -diff;
    });
  }, [episodes, selectedSeason, epSearch, epSortAsc]);

  // Related Tamil Anime suggestions based on genre/category overlap
  const relatedAnime = useMemo(() => {
    if (!anime || !movies) return [];
    const targetGenres = String(anime.category || '').toLowerCase().split(/[,/|]+/).map(s => s.trim()).filter(Boolean);
    return movies
      .filter(m => isAnimeRecord(m) && String(m.id || m.movieId) !== String(anime.id || anime.movieId) && String(m.status || '').toLowerCase() === 'active')
      .map(m => {
        const mCat = String(m.category || '').toLowerCase();
        const score = targetGenres.reduce((acc, g) => acc + (g && mCat.includes(g) ? 1 : 0), 0);
        return { item: m, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map(x => x.item);
  }, [anime, movies]);

  // Single-file quality probing when an anime entry is a Movie / OVA without episode list
  const [movieQualities, setMovieQualities] = useState({});
  useEffect(() => {
    if (!isMovieAnime || !anime) return;
    let isMounted = true;
    [
      { key: '360p', val: anime.p360 || anime.p460 || anime['460p'] },
      { key: '720p', val: anime.p720 || anime['720p'] },
      { key: '1080p', val: anime.p1080 || anime['1080p'] }
    ].forEach(({ key, val }) => {
      if (!val || val === '#') return;
      const resolved = resolveMediaUrl(val);
      fetchExactVideoSize(resolved).then((sz) => {
        if (isMounted && sz) setMovieQualities(prev => ({ ...prev, [key]: sz }));
      });
    });
    return () => { isMounted = false; };
  }, [isMovieAnime, anime]);

  useEffect(() => {
    if (anime) recordHistory(anime);
  }, [anime, recordHistory]);

  const navigateRoute = (url) => {
    window.history.pushState(null, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handlePlayEpisode = (episode, resumeTimeSec = 0) => {
    const sId = anime.id || anime.movieId;
    const epId = episode?.episodeId;
    let playerUrl = `/player?id=${encodeURIComponent(sId)}&ep=${encodeURIComponent(epId)}&quality=auto`;
    if (resumeTimeSec > 5) {
      playerUrl += `&t=${Math.floor(resumeTimeSec)}`;
    }
    const isAndroid = typeof window !== 'undefined' && (
      window.Android !== undefined ||
      window.androidBridge !== undefined ||
      window.location.search.includes('source=app') ||
      (typeof navigator !== 'undefined' && navigator.userAgent && navigator.userAgent.includes('wv'))
    );
    if (isAndroid) {
      window.location.href = playerUrl;
    } else {
      navigateRoute(playerUrl);
    }
  };

  const handlePlayMovieAnime = (quality) => {
    const id = anime.id || anime.movieId;
    navigateRoute(`/player?id=${encodeURIComponent(id)}&quality=${encodeURIComponent(quality)}&reward_granted=1`);
  };

  if (!animeId || !anime) {
    return (
      <div className="not-box">
        <i className="fa-solid fa-dragon" style={{ fontSize: '36px', color: '#10b981' }}></i>
        <p className="note">
          {!animeId ? 'No anime selected.' : 'Anime not found.'}{' '}
          <a
            href="/anime"
            onClick={(e) => { e.preventDefault(); navigateRoute('/anime'); }}
            style={{ color: 'var(--accent)' }}
          >
            Browse Tamil Anime
          </a>
        </p>
      </div>
    );
  }

  const isFavorite = favorites.some(fav => String(fav.movieId) === String(anime.id));
  const isComingSoon = anime.status && anime.status.toLowerCase() === 'coming soon';
  const posterSrc = resolveCatalogImage(anime);

  const handleShareClick = () => {
    const message =
      `VIP Movies - Watch Tamil Dubbed Anime\n\n` +
      `Watch ${anime.title} (${anime.year || '2026'}) in Tamil HD on VIP Movies!\n\n` +
      `Play Store:\nhttps://play.google.com/store/apps/details?id=com.vipmovies.tvkmovies`;
    if (navigator.share) {
      navigator.share({ text: message }).catch(() => {});
    } else {
      window.open('https://wa.me/?text=' + encodeURIComponent(message), '_blank');
    }
  };

  return (
    <div className="anime-watch-page">
      {isComingSoon && (
        <div className="coming-soon-overlay">
          <div className="coming-soon-box">
            <i className="fa-solid fa-lock" style={{ fontSize: '48px', color: 'var(--accent)', marginBottom: '16px' }}></i>
            <h2 style={{ fontSize: '22px', fontWeight: 700, marginBottom: '8px' }}>Coming Soon</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: '20px' }}>
              This anime is not yet available for streaming.
            </p>
            <a
              href="/anime"
              onClick={(e) => { e.preventDefault(); navigateRoute('/anime'); }}
              className="cs-home-btn"
            >
              <i className="fa-solid fa-dragon"></i> Back to Anime
            </a>
          </div>
        </div>
      )}

      <div style={isComingSoon ? { opacity: 0.5, filter: 'grayscale(40%)', pointerEvents: 'none', userSelect: 'none' } : {}}>
        {/* Top bar */}
        <div className="watch-topbar">
          <button
            className="btn-anime-back"
            type="button"
            onClick={() => navigateRoute('/anime')}
          >
            <i className="fa-solid fa-arrow-left"></i> All Anime
          </button>

          <div className="watch-topbar-actions">
            <button className="btn-whatsapp-share" onClick={handleShareClick}>
              <i className="fa-brands fa-whatsapp"></i> Share
            </button>
            <button
              id="favBtn"
              className={`btn-fav-watch${isFavorite ? ' active' : ''}`}
              onClick={() => toggleFavorite(anime)}
            >
              <i className={isFavorite ? 'fa-solid fa-heart' : 'fa-regular fa-heart'} id="favIcon"></i>
              <span id="favLabel">{isFavorite ? 'Saved' : 'Favorite'}</span>
            </button>
          </div>
        </div>

        {/* Poster */}
        <div className="watch-poster-wrap anime-poster-frame">
          <img
            id="image"
            className="watch-poster"
            src={posterSrc}
            alt={anime.title}
            onError={(e) => { e.target.style.display = 'none'; }}
          />
        </div>

        {/* Title & Badges */}
        <WatchTitleHeader item={anime} isSeries={!isMovieAnime} />

        {/* Anime Quick Action Bar (Continue / Start Episode 1 + Ready/Watched Progress) */}
        {!isMovieAnime && episodes.length > 0 && (
          <div className="anime-quick-bar">
            {watchSummary.resumeEpisode ? (
              <button
                type="button"
                className="anime-continue-btn"
                onClick={() => handlePlayEpisode(watchSummary.resumeEpisode, watchSummary.resumeTime)}
              >
                <i className="fa-solid fa-circle-play"></i>
                <span>
                  {watchSummary.resumeTime > 5
                    ? `Resume S${watchSummary.resumeEpisode.seasonNumber || 1} E${watchSummary.resumeEpisode.episodeNumber}`
                    : `Watch Episode ${watchSummary.resumeEpisode.episodeNumber}`}
                </span>
              </button>
            ) : (
              <div className="anime-continue-btn coming-soon">
                <i className="fa-regular fa-clock"></i>
                <span>Episodes Coming Soon</span>
              </div>
            )}
            <div className="anime-progress-pill">
              <i className="fa-solid fa-layer-group"></i>
              <span>{watchSummary.playableCount} / {episodes.length} Ready</span>
            </div>
            <div className="anime-progress-pill">
              <i className="fa-solid fa-check-double"></i>
              <span>{watchSummary.watchedCount} Watched</span>
            </div>
            <div className="anime-lang-pill">
              <i className="fa-solid fa-dragon"></i>
              <span>Tamil Audio &bull; MP4</span>
            </div>
          </div>
        )}

        {/* Compact Details Card */}
        <WatchDetailsCard
          item={anime}
          isSeries={!isMovieAnime}
          episodes={episodes}
          seasonsCount={seasons.length}
          qualityLabel="HD Tamil Audio"
        />

        {/* Storyline */}
        <div className="story-container">
          <h3 className="story-title"><i className="fa-solid fa-book-open"></i> Storyline / Overview</h3>
          <p className="story-text" id="story">{anime.story || 'Tamil dubbed anime streaming in HD quality.'}</p>
        </div>

        {/* Episodes Playlist OR Movie Anime Qualities */}
        {isMovieAnime ? (
          <div className="quality-box" id="animeMovieQualityBox">
            <h3 className="quality-header">
              <i className="fa-solid fa-circle-play"></i> Watch &amp; Download Tamil Anime Movie
            </h3>
            <div className="quality-list">
              {[
                { key: '360p', label: '360p SD', cls: 'quality-row-460', btnCls: 'p460', url: anime.p360 || anime.p460 || anime['460p'] },
                { key: '720p', label: '720p HD', cls: 'quality-row-720', btnCls: 'p720', url: anime.p720 || anime['720p'] },
                { key: '1080p', label: '1080p FHD', cls: 'quality-row-1080', btnCls: 'p1080', url: anime.p1080 || anime['1080p'] }
              ].map(q => {
                const valid = Boolean(q.url && String(q.url).trim() && q.url !== '#');
                return (
                  <div key={q.key} className={`quality-row ${q.cls}`}>
                    <div className="quality-meta-group">
                      <span className="quality-label-text">{q.label}</span>
                      {valid && movieQualities[q.key] && (
                        <span className="quality-size-badge">{movieQualities[q.key]}</span>
                      )}
                    </div>
                    <div className="quality-actions-group">
                      {valid ? (
                        <>
                          <button type="button" className={`quality-btn-play ${q.btnCls}`} onClick={() => handlePlayMovieAnime(q.key)}>
                            <i className="fa-solid fa-play"></i> Watch
                          </button>
                          <a className={`quality-btn-down ${q.btnCls}`} href={getDownloadUrl(q.url)} target="_blank" rel="noopener noreferrer">
                            <i className="fa-solid fa-download"></i> Download
                          </a>
                        </>
                      ) : (
                        <span className="anime-ep-coming-btn">
                          <i className="fa-solid fa-hourglass-half"></i> Coming Soon
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="quality-box series-episodes-box anime-episodes-box">
            <div className="series-episodes-header">
              <h3 className="quality-header" style={{ margin: 0 }}>
                <i className="fa-solid fa-dragon"></i> Anime Episodes ({episodes.length})
              </h3>

              <div className="anime-ep-tools">
                <input
                  type="text"
                  className="anime-ep-search-input"
                  placeholder="Jump to Ep #..."
                  value={epSearch}
                  onChange={(e) => setEpSearch(e.target.value)}
                />
                <button
                  type="button"
                  className="anime-ep-sort-btn"
                  onClick={() => setEpSortAsc(prev => !prev)}
                  title="Toggle episode order"
                >
                  <i className={`fa-solid ${epSortAsc ? 'fa-arrow-down-1-9' : 'fa-arrow-down-9-1'}`}></i>
                </button>
              </div>
            </div>

            {seasons.length > 0 && (
              <div className="anime-seasons-bar" role="tablist" aria-label="Anime Seasons">
                {seasons.map(s => {
                  const sCount = episodes.filter(e => (Number(e.seasonNumber) || 1) === s).length;
                  return (
                    <button
                      key={s}
                      type="button"
                      role="tab"
                      aria-selected={selectedSeason === s}
                      className={`season-tab-btn anime-season-btn${selectedSeason === s ? ' active' : ''}`}
                      onClick={() => setSelectedSeason(s)}
                    >
                      <span>Season {s}</span>
                      <span className="season-tab-count">({sCount})</span>
                    </button>
                  );
                })}
                {seasons.length > 1 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedSeason === 'all'}
                    className={`season-tab-btn anime-season-btn${selectedSeason === 'all' ? ' active' : ''}`}
                    onClick={() => setSelectedSeason('all')}
                  >
                    <span>All Seasons</span>
                    <span className="season-tab-count">({episodes.length})</span>
                  </button>
                )}
              </div>
            )}

            {seasonEpisodes.length === 0 ? (
              <div className="series-episodes-empty">
                <i className="fa-solid fa-tv"></i>
                <p>
                  {selectedSeason === 'all'
                    ? 'No matching episodes found.'
                    : `No episodes matched for Season ${selectedSeason}.`}
                </p>
              </div>
            ) : (
              <div className="anime-episodes-list">
                {seasonEpisodes.map((ep) => (
                  <AnimeEpisodeCard
                    key={ep.episodeId}
                    ep={ep}
                    anime={anime}
                    progress={watchSummary.progressByEp[ep.episodeId] || null}
                    isResumeTarget={watchSummary.resumeEpisode?.episodeId === ep.episodeId}
                    onPlay={(selectedEp) => handlePlayEpisode(selectedEp, watchSummary.progressByEp[selectedEp.episodeId]?.currentTime || 0)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* More Similar Tamil Anime Carousel */}
        {relatedAnime.length > 0 && (
          <div className="anime-related-section">
            <div className="info" style={{ paddingLeft: 0, paddingRight: 0 }}>
              <h2 className="info-head">More Tamil Anime Like This</h2>
              <h2 className="info-all" onClick={() => navigateRoute('/anime')}>
                View All <i className="fa-solid fa-chevron-right" style={{ fontSize: '11px' }}></i>
              </h2>
            </div>
            <div className="movie-scroll">
              {relatedAnime.map(rel => (
                <a
                  key={rel.id}
                  href={getWatchUrl ? getWatchUrl(rel) : `/watch-anime.html?id=${encodeURIComponent(rel.id)}`}
                  onClick={(e) => { e.preventDefault(); openMoviePreview(rel); }}
                  className="movie-card-link"
                >
                  <div className="movie-card">
                    <div className="movie-card-img-wrapper">
                      <img
                        className="movie-card-img"
                        src={resolveCatalogImage(rel)}
                        alt={rel.title}
                        loading="lazy"
                      />
                      {rel.year && <span className="movie-card-year-badge">{rel.year}</span>}
                      <div className="movie-card-overlay">
                        <div className="movie-card-play-btn">
                          <i className="fa-solid fa-play"></i>
                        </div>
                      </div>
                    </div>
                    <h1 className="movie-card-title">{rel.title}</h1>
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

