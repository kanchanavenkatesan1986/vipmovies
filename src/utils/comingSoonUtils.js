/**
 * Scheduled Coming Soon & Video Playability Helpers
 * Detects non-video placeholder links (e.g. Play Store URLs) and enables
 * openable premiere watch pages with bold red countdown banners instead of
 * blocking overlays or broken video player links.
 */

const PREMIERE_REMINDERS_KEY = 'vip_premiere_reminders';
const DEFAULT_AVENGERS_DROP_ISO = '2026-12-17T17:00:00+05:30';

export function isPlayableVideoUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === '#' || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'undefined') {
    return false;
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('play.google.com/') ||
    lower.includes('vip-movies.pages.dev') ||
    lower.includes('t.me/') ||
    lower.includes('whatsapp.com') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:')
  ) {
    return false;
  }

  return true;
}

export function hasPlayableMovieFiles(movie) {
  if (!movie) return false;
  return Boolean(
    isPlayableVideoUrl(movie.p360 || movie.p460 || movie['460p']) ||
    isPlayableVideoUrl(movie.p720 || movie['720p']) ||
    isPlayableVideoUrl(movie.p1080 || movie['1080p'])
  );
}

export function isRawComingSoonStatus(status) {
  const s = String(status || '').toLowerCase().trim();
  return s === 'coming soon' || s.startsWith('coming soon');
}

export function isAvengersDoomsdayMovie(movie) {
  if (!movie) return false;
  const id = String(movie.id || movie.movieId || '').toLowerCase().trim();
  const title = String(movie.title || '').toLowerCase();
  return id === 'hollywood-2026-00001' || /avengers[\s:\-]*dooms\s*day/i.test(title);
}

/**
 * Extracts drop time label and target timestamp when a movie is a scheduled
 * preview premiere that should open its detail/watch page normally.
 */
export function getPremiereScheduleInfo(movie) {
  if (!movie) {
    return { isScheduledPreview: false, isStandardLockedComingSoon: false, hasPlayableFiles: false };
  }

  const hasFiles = hasPlayableMovieFiles(movie);
  const rawStatus = String(movie.status || '').trim();
  const lowerStatus = rawStatus.toLowerCase();
  const isStatusCS = isRawComingSoonStatus(rawStatus);
  const isAvengers = isAvengersDoomsdayMovie(movie);

  // If real video files exist AND status is active, treat as a normal playable movie
  if (hasFiles && lowerStatus === 'active') {
    return {
      isScheduledPreview: false,
      isStandardLockedComingSoon: false,
      hasPlayableFiles: true,
      bannerLabel: '',
      shortBadge: '',
      targetTimestamp: null
    };
  }

  // Detect time expression inside status or release (e.g. "coming soon 5:00pm today")
  const combinedHint = `${rawStatus} ${movie.release || ''}`;
  const timeMatch = combinedHint.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  const isScheduledTag = Boolean(
    timeMatch ||
    lowerStatus.includes('today') ||
    lowerStatus.includes('premiere') ||
    isAvengers
  );

  // Openable scheduled preview applies to Avengers Doomsday (while no playable files or CS status)
  // or any movie with an explicit schedule/premiere status.
  if (isScheduledTag && (isStatusCS || !hasFiles)) {
    let hour24 = 17;
    let minute = 0;
    let timeText = '5:00 PM';

    if (timeMatch) {
      let h = parseInt(timeMatch[1], 10);
      const m = parseInt(timeMatch[2] || '0', 10);
      const mer = timeMatch[3].toUpperCase();
      if (mer === 'PM' && h < 12) h += 12;
      if (mer === 'AM' && h === 12) h = 0;
      hour24 = h;
      minute = isNaN(m) ? 0 : m;
      timeText = `${parseInt(timeMatch[1], 10)}:${String(minute).padStart(2, '0')} ${mer}`;
    }

    const baseDate = new Date();
    const targetDate = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate(),
      hour24,
      minute,
      0,
      0
    );

    const parsedFallback = isAvengers ? Date.parse(DEFAULT_AVENGERS_DROP_ISO) : NaN;
    const targetTimestamp = !Number.isNaN(parsedFallback) && parsedFallback > Date.now()
      ? parsedFallback
      : targetDate.getTime();

    return {
      isScheduledPreview: true,
      isStandardLockedComingSoon: false,
      hasPlayableFiles: hasFiles,
      timeText,
      bannerLabel: `COMING SOON — TODAY ${timeText}`,
      shortBadge: `COMING SOON • ${timeText} TODAY`,
      targetTimestamp
    };
  }

  // Fallback for regular old "Coming Soon" catalog entries (kept locked)
  return {
    isScheduledPreview: false,
    isStandardLockedComingSoon: isStatusCS,
    hasPlayableFiles: hasFiles,
    bannerLabel: isStatusCS ? 'COMING SOON' : '',
    shortBadge: isStatusCS ? 'Coming Soon' : '',
    targetTimestamp: null
  };
}

export function isPremiereReminderSaved(movieId) {
  if (!movieId) return false;
  try {
    const raw = localStorage.getItem(PREMIERE_REMINDERS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) && list.includes(String(movieId).trim());
  } catch {
    return false;
  }
}

export function togglePremiereReminder(movieId) {
  if (!movieId) return false;
  const cleanId = String(movieId).trim();
  try {
    const raw = localStorage.getItem(PREMIERE_REMINDERS_KEY);
    const list = Array.isArray(raw ? JSON.parse(raw) : []) ? JSON.parse(raw || '[]') : [];
    const exists = list.includes(cleanId);
    const next = exists ? list.filter((x) => x !== cleanId) : [...list, cleanId];
    localStorage.setItem(PREMIERE_REMINDERS_KEY, JSON.stringify(next));
    return !exists;
  } catch {
    return false;
  }
}
