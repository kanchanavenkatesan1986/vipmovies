import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../AppContext';
import { fetchExactVideoSize, probeVideoDuration, parseSizeFromUrl, getDownloadUrl, resolveMediaUrl } from '../utils/mediaUtils';
import WatchDetailsCard, { WatchTitleHeader } from '../components/WatchDetailsCard';

function getSeriesImageUrl(series, episodeImage = '') {
  const img = episodeImage || (series ? series.image : '') || '';
  if (!img) return '';
  if (img.startsWith('http://') || img.startsWith('https://')) return img;
  const type = (series?.type || '').toLowerCase();
  const year = series?.year || '';
  if (img && type && year) return `/src/images/${type}/${year}/${img}`;
  return img;
}

/**
 * Individual Episode Row with dynamic size & duration probing,
 * enlarged visible thumbnail, separate player navigation, and target="_blank" download.
 */
function EpisodeRow({ ep, series, onPlay }) {
  const [exactSize, setExactSize] = useState(() => parseSizeFromUrl(ep.clickurl));
  const [exactDuration, setExactDuration] = useState(() => ep.duration || '');

  useEffect(() => {
    let isMounted = true;
    const raw = ep.clickurl;
    if (!raw || !raw.trim() || raw.trim() === '#') return;
    const url = resolveMediaUrl(raw);
    if (!url || !url.startsWith('http')) return;

    // Probe exact video size from Cloudflare R2 CDN Worker (Content-Length / Range header)
    fetchExactVideoSize(url).then((size) => {
      if (isMounted && size) setExactSize(size);
    });

    // Probe exact duration from video metadata if not manually set
    if (!ep.duration || ep.duration.trim() === '') {
      probeVideoDuration(url, ep.duration).then((dur) => {
        if (isMounted && dur) setExactDuration(dur);
      });
    }

    return () => {
      isMounted = false;
    };
  }, [ep.clickurl, ep.duration]);

  const hasClickUrl = Boolean(ep.clickurl && ep.clickurl.trim() && ep.clickurl !== '#');
  const epImgSrc = getSeriesImageUrl(series, ep.image);

  return (
    <div className="episode-row">
      {/* Left: Enlarged Thumbnail & Info */}
      <div className="episode-main">
        
        {/* Enlarged Thumbnail Container (135px × 80px 16:9 widescreen) */}
        <div
          className={`episode-thumb${hasClickUrl ? ' playable' : ''}`}
          onClick={() => hasClickUrl && onPlay(ep)}
        >
          {epImgSrc ? (
            <img
              src={epImgSrc}
              alt={ep.title}
              className="episode-thumb-img"
              onError={(e) => {
                const fallback = series?.image ? `/src/images/${(series.type || '').toLowerCase()}/${series.year || '2026'}/${series.image}` : '';
                if (fallback && !e.target.src.endsWith(encodeURIComponent(series.image || ''))) {
                  e.target.src = fallback;
                } else {
                  e.target.style.display = 'none';
                }
              }}
            />
          ) : (
            <div className="episode-thumb-placeholder">
              <i className="fa-solid fa-film"></i>
            </div>
          )}

          {/* Episode Number Badge */}
          <span className="episode-ep-badge">
            EP {ep.episodeNumber}
          </span>
        </div>

        {/* Title & Metadata Badges */}
        <div className="episode-info">
          <h4 className="episode-title">
            {ep.title}
          </h4>

          {/* Metadata Badges (Season, Duration, Size, Quality) */}
          <div className="episode-meta-row">
            <span className="episode-seq">
              S{ep.seasonNumber || 1} • Ep {ep.episodeNumber}
            </span>

            {/* Exact Duration Badge */}
            {(exactDuration || ep.duration) && (
              <span className="episode-dur-pill">
                <i className="fa-regular fa-clock"></i>
                <span>{exactDuration || ep.duration}</span>
              </span>
            )}

            {/* Exact Video Size from Cloudflare R2 CDN */}
            {exactSize && (
              <span className="quality-size-badge episode-size-pill">
                <i className="fa-solid fa-hard-drive"></i> {exactSize}
              </span>
            )}

            {/* Quality Tag */}
            <span className="episode-qual-pill">
              1080p FHD
            </span>
          </div>
        </div>

      </div>

      {/* Right: Action Buttons (Play & Download target="_blank") */}
      <div className="episode-actions">
        {hasClickUrl ? (
          <>
            {/* Play Button -> Separate Player Page */}
            <button
              type="button"
              className="quality-btn-play p720 episode-action-btn"
              title={`Play Episode ${ep.episodeNumber} in Player`}
              onClick={() => onPlay(ep)}
            >
              <i className="fa-solid fa-play"></i>
              <span>Play</span>
            </button>

            {/* Download Button -> target="_blank" forces direct download via ?download=1 */}
            <a
              className="quality-btn-down p720 episode-action-btn"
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
          <span className="quality-unavailable-tag">
            Unavailable
          </span>
        )}
      </div>

    </div>
  );
}

export default function WatchSeriesView({ seriesId }) {
  const { movies, favorites, toggleFavorite, recordHistory } = useApp();

  // Find parent series record
  const series = useMemo(() => {
    if (!seriesId || !movies || movies.length === 0) return null;
    const cleanId = String(seriesId).trim();
    return movies.find(m => String(m.id || m.movieId).trim() === cleanId) || null;
  }, [seriesId, movies]);

  // If record is actually a movie, redirect to watch-movie.html
  useEffect(() => {
    if (series && series.contentType === 'movie' && (!series.episodes || series.episodes.length === 0)) {
      const id = series.id || series.movieId;
      window.history.replaceState(null, '', `/watch-movie.html?id=${encodeURIComponent(id)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [series]);

  // Parse episodes array safely
  const episodes = useMemo(() => {
    if (!series) return [];
    if (Array.isArray(series.episodes)) return series.episodes;
    if (typeof series.episodes === 'string') {
      try {
        return JSON.parse(series.episodes);
      } catch {
        return [];
      }
    }
    return [];
  }, [series]);

  // Detect available seasons
  const seasons = useMemo(() => {
    const sSet = new Set(episodes.map(e => Number(e.seasonNumber) || 1));
    sSet.add(1);
    return Array.from(sSet).sort((a, b) => a - b);
  }, [episodes]);

  const [selectedSeason, setSelectedSeason] = useState(1);

  // Filter episodes by selected season
  const seasonEpisodes = useMemo(() => {
    return episodes
      .filter(e => (Number(e.seasonNumber) || 1) === selectedSeason)
      .sort((a, b) => (Number(a.episodeNumber) || 0) - (Number(b.episodeNumber) || 0));
  }, [episodes, selectedSeason]);

  // Record history on open
  useEffect(() => {
    if (series) {
      recordHistory(series);
    }
  }, [series, recordHistory]);

  if (!seriesId) {
    return (
      <div className="not-box">
        <i className="fa-solid fa-circle-exclamation"></i>
        <p className="note">
          No series selected. Go back to <a href="/home" onClick={(e) => { e.preventDefault(); window.history.pushState(null, '', '/home'); window.dispatchEvent(new PopStateEvent('popstate')); }} style={{ color: 'var(--accent)' }}>Home</a>.
        </p>
      </div>
    );
  }

  if (!series) {
    return (
      <div className="not-box">
        <i className="fa-solid fa-circle-exclamation"></i>
        <p className="note">
          Series not found. Go back to <a href="/home" onClick={(e) => { e.preventDefault(); window.history.pushState(null, '', '/home'); window.dispatchEvent(new PopStateEvent('popstate')); }} style={{ color: 'var(--accent)' }}>Home</a>.
        </p>
      </div>
    );
  }

  const isFavorite = favorites.some(fav => String(fav.movieId) === String(series.id));
  const isComingSoon = series.status && series.status.toLowerCase() === 'coming soon';

  const handleFavoriteClick = () => toggleFavorite(series);

  const handleShareClick = () => {
    const message =
      `VIP Movies - Watch Free Tamil & Hollywood Series 🎬\n\n` +
      `Watch ${series.title} (${series.year}) on VIP Movies!\n\n` +
      `Play Store:\nhttps://play.google.com/store/apps/details?id=com.vipmovies.tvkmovies`;
    if (navigator.share) {
      navigator.share({ text: message }).catch(() => {});
    } else {
      window.open("https://wa.me/?text=" + encodeURIComponent(message), "_blank");
    }
  };

  /**
   * Navigate to separate player page with native ad trigger (?reward= query)
   * Supports Android WebView interception (shouldOverrideUrlLoading) and SPA routing.
   */
  const handlePlayEpisode = (episode, quality = 'auto') => {
    const sId = series.id || series.movieId;
    const epId = episode?.episodeId;
    // Use ?id= (NOT ?reward=) so episode play does NOT re-trigger ad flow
    const playerUrl = `/player?id=${encodeURIComponent(sId)}&ep=${encodeURIComponent(epId)}&quality=${encodeURIComponent(quality)}`;

    const isAndroid = typeof window !== 'undefined' && (
      window.Android !== undefined ||
      window.androidBridge !== undefined ||
      window.location.search.includes('source=app') ||
      (typeof navigator !== 'undefined' && navigator.userAgent && navigator.userAgent.includes('wv'))
    );

    if (isAndroid) {
      window.location.href = playerUrl;
    } else {
      window.history.pushState(null, '', playerUrl);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const posterSrc = getSeriesImageUrl(series);

  return (
    <>
      {/* Coming Soon Overlay */}
      {isComingSoon && (
        <div className="coming-soon-overlay">
          <div className="coming-soon-box">
            <i className="fa-solid fa-lock" style={{ fontSize: '48px', color: 'var(--accent)', marginBottom: '16px' }}></i>
            <h2 style={{ fontSize: '22px', fontWeight: 700, marginBottom: '8px' }}>Coming Soon</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: '20px' }}>
              This series is not yet available for streaming.
            </p>
            <a href="/home" onClick={(e) => { e.preventDefault(); window.history.pushState(null, '', '/home'); window.dispatchEvent(new PopStateEvent('popstate')); }} className="cs-home-btn">
              <i className="fa-solid fa-house"></i> Back to Home
            </a>
          </div>
        </div>
      )}

      <div style={isComingSoon ? { opacity: 0.5, filter: 'grayscale(40%)', pointerEvents: 'none', userSelect: 'none' } : {}}>

        {/* ── TOP BAR: WhatsApp share (left) + Favorite button (right) ── */}
        <div className="watch-topbar">
          <button className="btn-whatsapp-share" onClick={handleShareClick}>
            <i className="fa-brands fa-whatsapp"></i> Share on WhatsApp
          </button>

          <button
            id="favBtn"
            className={`btn-fav-watch${isFavorite ? ' active' : ''}`}
            onClick={handleFavoriteClick}
          >
            <i className={isFavorite ? 'fa-solid fa-heart' : 'fa-regular fa-heart'} id="favIcon"></i>
            <span id="favLabel">{isFavorite ? 'Saved' : 'Favorite'}</span>
          </button>
        </div>

        {/* ── POSTER: centered and big ── */}
        <div className="watch-poster-wrap">
          <img
            id="image"
            className="watch-poster"
            src={posterSrc}
            alt={series.title}
            onError={(e) => { e.target.style.display = 'none'; }}
          />
        </div>

        {/* ── TITLE & RIGHT-END YEAR / SERIES BADGE ── */}
        <WatchTitleHeader item={series} isSeries={true} />

        {/* ── UNIFIED SINGLE DETAILS BOX ── */}
        <WatchDetailsCard
          item={series}
          isSeries={true}
          episodes={episodes}
          seasonsCount={seasons.length}
          qualityLabel="1080p FHD"
        />

        {/* ── STORYLINE ── */}
        <div className="story-container">
          <h3 className="story-title"><i className="fa-solid fa-book-open"></i> Storyline / Overview</h3>
          <p className="story-text" id="story">{series.story || 'No description available for this series.'}</p>
        </div>

        {/* ── EPISODES PLAYLIST SECTION ── */}
        <div className="quality-box series-episodes-box">
          
          <div className="series-episodes-header">
            <h3 className="quality-header" style={{ margin: 0 }}>
              <i className="fa-solid fa-list-ul"></i> Episodes &amp; Seasons ({episodes.length})
            </h3>

            {/* Season Selector Tabs */}
            {seasons.length > 1 && (
              <div className="season-tabs-bar">
                {seasons.map(s => {
                  const sCount = episodes.filter(e => (Number(e.seasonNumber) || 1) === s).length;
                  const isCur = selectedSeason === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      className={`season-tab-btn${isCur ? ' active' : ''}`}
                      onClick={() => setSelectedSeason(s)}
                    >
                      Season {s}
                      <span className="season-tab-count">({sCount})</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Empty Episodes Message */}
          {seasonEpisodes.length === 0 ? (
            <div className="series-episodes-empty">
              <i className="fa-solid fa-tv"></i>
              <p>
                No episodes currently available for Season {selectedSeason}. Check back soon!
              </p>
            </div>
          ) : (
            <div className="series-episodes-list">
              {seasonEpisodes.map((ep) => (
                <EpisodeRow
                  key={ep.episodeId}
                  ep={ep}
                  series={series}
                  onPlay={handlePlayEpisode}
                />
              ))}
            </div>
          )}

        </div>

      </div>
    </>
  );
}
