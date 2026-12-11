import React from 'react';

/**
 * Extracts a 4-digit release year from explicit year field, release string, or title.
 */
function resolveDisplayYear(item) {
  if (!item) return '';
  if (item.year && String(item.year).trim()) {
    return String(item.year).trim();
  }
  const fromRelease = String(item.release || '').match(/\b(19\d\d|20\d\d)\b/);
  if (fromRelease) return fromRelease[1];
  const fromTitle = String(item.title || '').match(/\b(19\d\d|20\d\d)\b/);
  if (fromTitle) return fromTitle[1];
  return '';
}

/**
 * Title row with right-end Year badge (and optional Series pill).
 */
export function WatchTitleHeader({ item, isSeries = false }) {
  if (!item) return null;
  const displayYear = resolveDisplayYear(item);
  const isAnime = String(item.type || '').toLowerCase() === 'anime' || String(item.id || '').toLowerCase().startsWith('tamil-anime');

  return (
    <div className="watch-title-row">
      <h1 className="movie-title" id="title">
        {item.title}
      </h1>
      {(isAnime || isSeries || displayYear) && (
        <div className="watch-title-badges">
          {isAnime && (
            <span className="watch-anime-badge">
              <i className="fa-solid fa-dragon"></i>
              <span>ANIME</span>
            </span>
          )}
          {isSeries && (
            <span className="watch-series-badge">
              <i className="fa-solid fa-tv"></i>
              <span>SERIES</span>
            </span>
          )}
          {displayYear && (
            <span className="watch-year-badge" id="yearBadge" title={`Release Year: ${displayYear}`}>
              <i className="fa-regular fa-calendar"></i>
              <span>{displayYear}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Compact, single-box details card for both Movie Watch and Series Watch pages.
 * Keeps Language, Release, Duration, Genre, Director, Format/Episodes, and Starring
 * in one slim, readable container.
 */
export default function WatchDetailsCard({
  item,
  isSeries = false,
  episodes = [],
  seasonsCount = 1,
  qualityLabel = ''
}) {
  if (!item) return null;

  const displayType = item.type
    ? String(item.type).trim().charAt(0).toUpperCase() + String(item.type).trim().slice(1)
    : '';

  const firstEpDuration = isSeries
    ? (episodes.find(e => e && e.duration && String(e.duration).trim())?.duration || '')
    : '';

  const durationValue = item.duration && String(item.duration).trim()
    ? String(item.duration).trim()
    : (firstEpDuration ? `${firstEpDuration} / Ep` : '-');

  const releaseValue = item.release && String(item.release).trim()
    ? String(item.release).trim()
    : (item.year ? String(item.year).trim() : '-');

  const categoryValue = item.category && String(item.category).trim()
    ? String(item.category).trim()
    : (displayType || '-');

  const starringValue = item.starring && String(item.starring).trim()
    ? String(item.starring).trim()
    : '-';

  const infoItems = isSeries
    ? [
        {
          id: 'language',
          icon: 'fa-solid fa-language',
          label: 'Language',
          value: item.language || '-'
        },
        {
          id: 'release',
          icon: 'fa-regular fa-calendar-days',
          label: 'Release',
          value: releaseValue
        },
        {
          id: 'duration',
          icon: 'fa-regular fa-clock',
          label: 'Duration',
          value: durationValue
        },
        {
          id: 'episodesCount',
          icon: 'fa-solid fa-layer-group',
          label: 'Episodes',
          value: `${seasonsCount} ${seasonsCount === 1 ? 'Season' : 'Seasons'} • ${episodes.length} Eps`
        },
        {
          id: 'category',
          icon: 'fa-solid fa-tags',
          label: 'Genre',
          value: categoryValue
        },
        {
          id: 'director',
          icon: 'fa-solid fa-clapperboard',
          label: 'Director',
          value: item.director || '-'
        }
      ]
    : [
        {
          id: 'language',
          icon: 'fa-solid fa-language',
          label: 'Language',
          value: item.language || '-'
        },
        {
          id: 'release',
          icon: 'fa-regular fa-calendar-days',
          label: 'Release',
          value: releaseValue
        },
        {
          id: 'duration',
          icon: 'fa-regular fa-clock',
          label: 'Duration',
          value: durationValue
        },
        {
          id: 'category',
          icon: 'fa-solid fa-tags',
          label: 'Genre',
          value: categoryValue
        },
        {
          id: 'director',
          icon: 'fa-solid fa-clapperboard',
          label: 'Director',
          value: item.director || '-'
        },
        {
          id: 'qualityInfo',
          icon: 'fa-solid fa-film',
          label: 'Quality',
          value: qualityLabel || 'HD'
        }
      ];

  return (
    <section className="watch-details-card" aria-label={isSeries ? 'Series Details' : 'Movie Details'}>
      <div className="watch-details-grid">
        {infoItems.map((cell) => (
          <div className="watch-detail-cell" key={cell.id}>
            <i className={`${cell.icon} watch-detail-ico`} aria-hidden="true"></i>
            <span className="watch-detail-label">{cell.label}:</span>
            <span className="watch-detail-value" id={cell.id}>
              {cell.value}
            </span>
          </div>
        ))}
      </div>

      <div className="watch-details-cast">
        <i className="fa-solid fa-users watch-detail-ico" aria-hidden="true"></i>
        <span className="watch-detail-label">Starring:</span>
        <span className="watch-detail-value" id="starring">
          {starringValue}
        </span>
      </div>
    </section>
  );
}
