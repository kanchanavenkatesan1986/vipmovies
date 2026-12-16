import React from 'react';
import { useApp } from '../AppContext';
import { isAnimeRecord, parseEpisodesList, resolveCatalogImage } from '../utils/animeUtils';
import { getPremiereScheduleInfo } from '../utils/comingSoonUtils';

export default function MovieUnlockModal() {
  const { previewMovie, closeMoviePreview, triggerRewardedAd, isAdLoading } = useApp();

  if (!previewMovie) return null;

  const scheduleInfo = getPremiereScheduleInfo(previewMovie);
  const isScheduledPreview = scheduleInfo.isScheduledPreview;
  const isComingSoon = scheduleInfo.isStandardLockedComingSoon;
  const episodes = parseEpisodesList(previewMovie);
  const isAnime = isAnimeRecord(previewMovie);
  const isSeries = previewMovie.contentType === 'series' || episodes.length > 0;
  const movieType = (previewMovie.type || '').toLowerCase();
  const normalizedType = isAnime
    ? 'Tamil Anime'
    : (isSeries ? 'Series' : (movieType ? movieType.charAt(0).toUpperCase() + movieType.slice(1) : 'Movie'));
  const posterUrl = resolveCatalogImage(previewMovie);

  return (
    <div className="glass-modal-backdrop" onClick={closeMoviePreview}>
      <div className="glass-modal-card" onClick={(e) => e.stopPropagation()}>
        
        {/* Top Header bar with Close Button */}
        <div className="glass-modal-header">
          <div className="glass-modal-title-group">
            <span
              className="glass-badge-type"
              style={
                isAnime
                  ? { background: 'rgba(16,185,129,0.2)', color: '#34d399', border: '1px solid rgba(16,185,129,0.35)' }
                  : (isSeries ? { background: 'rgba(229,9,20,0.2)', color: 'var(--accent)', border: '1px solid rgba(229,9,20,0.3)' } : {})
              }
            >
              <i className={`fa-solid ${isAnime ? 'fa-dragon' : (isSeries ? 'fa-tv' : 'fa-clapperboard')}`} style={{ marginRight: '5px', fontSize: '9px' }}></i>
              {normalizedType}
            </span>
            <span className="glass-badge-year">
              <i className="fa-solid fa-calendar-days" style={{ marginRight: '4px', fontSize: '9px', opacity: 0.85 }}></i>
              {previewMovie.year || '2026'}
            </span>
          </div>
          <button 
            className="glass-modal-close-btn" 
            onClick={closeMoviePreview}
            aria-label="Close modal"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        {/* Full Portrait Poster Section */}
        <div className="glass-poster-section">
          <div className="glass-portrait-frame">
            <img 
              src={posterUrl} 
              alt={previewMovie.title} 
              className="glass-portrait-img"
            />
            {isComingSoon && <span className="glass-badge-cs">Coming Soon</span>}
            {isScheduledPreview && (
              <span className="glass-badge-cs premiere-red-modal-badge">
                {scheduleInfo.shortBadge}
              </span>
            )}
          </div>
        </div>

        {/* Modal Info Content (Compact, no scroll) */}
        <div className="glass-modal-content">
          <h2 className="glass-movie-title">{previewMovie.title}</h2>
          
          <div className="glass-meta-pills">
            <span className="glass-pill">
              <i className="fa-solid fa-language"></i> {previewMovie.language || 'Tamil'}
            </span>
            {previewMovie.duration && (
              <span className="glass-pill">
                <i className="fa-regular fa-clock"></i> {previewMovie.duration}
              </span>
            )}
            {isAnime && episodes.length > 0 && (
              <span className="glass-pill">
                <i className="fa-solid fa-layer-group"></i> {episodes.length} Eps
              </span>
            )}
            <span className="glass-pill highlight">
              <i className="fa-solid fa-film"></i> HD 1080p
            </span>
          </div>

          {/* Sponsor Access / Premiere Drop Box */}
          <div className={`glass-policy-box${isScheduledPreview ? ' premiere-modal-alert' : ''}`}>
            <div className="glass-policy-icon-wrap">
              <i className={`fa-solid ${isScheduledPreview ? 'fa-clock' : 'fa-shield-halved'} glass-policy-icon`} style={isScheduledPreview ? { color: '#ff3b3b' } : {}}></i>
            </div>
            <div className="glass-policy-text">
              {isScheduledPreview ? (
                <>
                  <strong style={{ color: '#ff4242', fontWeight: 900, fontSize: '13.5px', textTransform: 'uppercase' }}>
                    COMING SOON &bull; TODAY {scheduleInfo.timeText || '5:00 PM'}
                  </strong>
                  <span>Video file unlocks Today at {scheduleInfo.timeText || '5:00 PM'}. Open movie page now for details &amp; live countdown!</span>
                </>
              ) : (
                <>
                  <strong><i className="fa-solid fa-sparkles" style={{ color: '#10b981', marginRight: '5px' }}></i> Sponsor Access</strong>
                  <span>Watch a short sponsor message to unlock full {isSeries ? 'series episodes' : 'movie'} streaming &amp; downloads.</span>
                </>
              )}
            </div>
          </div>

          {/* Fully Visible Action Buttons */}
          <div className="glass-modal-actions">
            {isComingSoon ? (
              <button className="btn-glass-action disabled" disabled>
                <i className="fa-solid fa-lock"></i> Coming Soon
              </button>
            ) : (
              <button 
                className={`btn-glass-action primary${isScheduledPreview ? ' premiere-open-btn' : ''}`}
                onClick={() => triggerRewardedAd(previewMovie)}
                disabled={isAdLoading}
              >
                {isAdLoading ? (
                  <><i className="fa-solid fa-spinner fa-spin"></i> Opening Page...</>
                ) : isScheduledPreview ? (
                  <><i className="fa-solid fa-fire"></i> Open Movie &bull; Coming Soon {scheduleInfo.timeText || '5:00 PM'}</>
                ) : (
                  <><i className="fa-solid fa-play"></i> Watch Ad to Unlock {isAnime ? 'Anime' : (isSeries ? 'Series' : 'Movie')}</>
                )}
              </button>
            )}

            <button className="btn-glass-action secondary" onClick={closeMoviePreview}>
              <i className="fa-solid fa-arrow-left"></i> Cancel / Go Back
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
