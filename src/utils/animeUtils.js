import { playerStorage } from '../components/player/playerUtils.js';

/**
 * Checks whether a catalog item belongs to the dedicated Tamil Anime collection.
 */
export function isAnimeRecord(item) {
  if (!item) return false;
  const type = String(item.type || '').toLowerCase().trim();
  const id = String(item.id || item.movieId || '').toLowerCase().trim();
  return type === 'anime' || id.startsWith('tamil-anime') || id.startsWith('anime-');
}

/**
 * Parses an item's episodes array safely from either Array or JSON string.
 */
export function parseEpisodesList(item) {
  if (!item) return [];
  if (Array.isArray(item.episodes)) return item.episodes;
  if (typeof item.episodes === 'string') {
    try {
      const parsed = JSON.parse(item.episodes);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Resolves a local or external image URL for a movie, anime, or episode thumbnail.
 */
export function resolveCatalogImage(item, overrideImage = '') {
  const img = overrideImage || item?.image || '';
  if (!img) return '';
  if (img.startsWith('http://') || img.startsWith('https://')) return img;
  const type = String(item?.type || (isAnimeRecord(item) ? 'anime' : '')).toLowerCase().trim();
  const year = String(item?.year || '2026').trim();
  if (img && type && year) return `/src/images/${type}/${year}/${img}`;
  return img;
}

/**
 * Extracts numeric ID suffix for descending sort order.
 */
export function getCatalogNumericOrder(id) {
  if (!id) return 0;
  if (typeof window !== 'undefined' && typeof window.getMovieNumber === 'function') {
    const num = window.getMovieNumber(id);
    if (!isNaN(num) && num !== 0) return num;
  }
  const parts = String(id).split(/[-_]/);
  const last = parseInt(parts[parts.length - 1], 10);
  return isNaN(last) ? 0 : last;
}

/**
 * Summarizes local playback progress across episodes of an anime series.
 * Reads real player progress saved by AdvancedVideoPlayer under `${animeId}_${episodeId}`.
 */
export function isPlayableEpisode(ep) {
  return Boolean(ep && ep.clickurl && String(ep.clickurl).trim() && String(ep.clickurl).trim() !== '#');
}

export function getAnimeWatchSummary(anime, episodes = []) {
  const sId = String(anime?.id || anime?.movieId || '').trim();
  const playableEps = episodes.filter(isPlayableEpisode);
  if (!sId || !episodes.length) {
    return { resumeEpisode: playableEps[0] || null, resumeTime: 0, watchedCount: 0, playableCount: playableEps.length, progressByEp: {} };
  }

  const progressByEp = {};
  let latestEp = null;
  let latestTs = 0;
  let watchedCount = 0;

  for (const ep of episodes) {
    const epId = ep?.episodeId;
    if (!epId) continue;
    const saved = playerStorage.getProgress(`${sId}_${epId}`);
    if (saved && saved.duration > 0) {
      const pct = Math.min(100, Math.max(0, Number(saved.percentage) || 0));
      const isWatched = pct >= 85;
      if (isWatched) watchedCount++;
      progressByEp[epId] = {
        currentTime: Number(saved.currentTime) || 0,
        duration: Number(saved.duration) || 0,
        percentage: pct,
        isWatched,
        timestamp: Number(saved.timestamp) || 0
      };
      if (isPlayableEpisode(ep) && (Number(saved.timestamp) || 0) > latestTs) {
        latestTs = Number(saved.timestamp) || 0;
        latestEp = ep;
      }
    }
  }

  let resumeEpisode = latestEp || playableEps[0] || null;
  let resumeTime = 0;
  if (latestEp && progressByEp[latestEp.episodeId]) {
    const p = progressByEp[latestEp.episodeId];
    if (p.isWatched) {
      const idx = playableEps.findIndex(e => String(e.episodeId) === String(latestEp.episodeId));
      if (idx !== -1 && idx + 1 < playableEps.length) {
        resumeEpisode = playableEps[idx + 1];
      }
    } else {
      resumeTime = p.currentTime;
    }
  }

  return { resumeEpisode, resumeTime, watchedCount, playableCount: playableEps.length, progressByEp };
}
