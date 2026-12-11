import React from 'react';

export default function YearsView() {
  const baseYear = 2022;
  const currentYear = new Date().getFullYear();
  const years = [];
  for (let y = currentYear; y >= baseYear; y--) {
    years.push(String(y));
  }

  const handleYearClick = (type, year) => {
    window.history.pushState(null, '', `/list?type=${type}&year=${year}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handleAnimeCollectionClick = (filter = 'all') => {
    const qs = filter && filter !== 'all' ? `?filter=${filter}` : '';
    window.history.pushState(null, '', `/anime${qs}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <>
      {/* Page Hero */}
      <div className="page-hero years-hero">
        <h1><i className="fa-solid fa-calendar-days"></i> Movie Collections</h1>
        <p>Explore Tamil, Hollywood &amp; Tamil Anime collections</p>
      </div>

      {/* Tamil Anime Collection */}
      <h2 className="category-heading">
        <i className="fa-solid fa-dragon" style={{ color: '#10b981' }}></i> Tamil Anime Collection
      </h2>
      <div className="years-grid">
        <div className="year-card anime-collection-card" onClick={() => handleAnimeCollectionClick('all')}>
          <div className="year-card-icon anime-card-icon">
            <i className="fa-solid fa-dragon"></i>
          </div>
          <div className="year-card-content">
            <span className="year-card-title">All Tamil Anime</span>
            <span className="year-card-sub">Full Grid &bull; Series &amp; Movies</span>
          </div>
          <div className="year-card-arrow">
            <i className="fa-solid fa-arrow-right"></i>
          </div>
        </div>
        <div className="year-card anime-collection-card" onClick={() => handleAnimeCollectionClick('series')}>
          <div className="year-card-icon anime-card-icon">
            <i className="fa-solid fa-tv"></i>
          </div>
          <div className="year-card-content">
            <span className="year-card-title">Tamil Anime Series</span>
            <span className="year-card-sub">All Seasons &amp; Episodes</span>
          </div>
          <div className="year-card-arrow">
            <i className="fa-solid fa-arrow-right"></i>
          </div>
        </div>
        <div className="year-card anime-collection-card" onClick={() => handleAnimeCollectionClick('movie')}>
          <div className="year-card-icon anime-card-icon">
            <i className="fa-solid fa-clapperboard"></i>
          </div>
          <div className="year-card-content">
            <span className="year-card-title">Tamil Anime Movies</span>
            <span className="year-card-sub">Full HD Feature Films</span>
          </div>
          <div className="year-card-arrow">
            <i className="fa-solid fa-arrow-right"></i>
          </div>
        </div>
      </div>

      {/* Tamil Movie Collections */}
      <h2 className="category-heading">
        <i className="fa-solid fa-film"></i> Tamil Movie Collections
      </h2>
      <div className="years-grid">
        {years.map(yr => (
          <div
            key={`tamil-${yr}`}
            className="year-card tamil-card"
            onClick={() => handleYearClick('tamil', yr)}
          >
            <div className="year-card-icon">
              <i className="fa-solid fa-calendar-days"></i>
            </div>
            <div className="year-card-content">
              <span className="year-card-title">{yr} Tamil Movies</span>
              <span className="year-card-sub">Browse {yr} Releases</span>
            </div>
            <div className="year-card-arrow">
              <i className="fa-solid fa-arrow-right"></i>
            </div>
          </div>
        ))}
      </div>

      {/* Hollywood Movie Collections */}
      <h2 className="category-heading">
        <i className="fa-solid fa-clapperboard"></i> Hollywood Movie Collections
      </h2>
      <div className="years-grid">
        {years.map(yr => (
          <div
            key={`hollywood-${yr}`}
            className="year-card hollywood-card"
            onClick={() => handleYearClick('hollywood', yr)}
          >
            <div className="year-card-icon">
              <i className="fa-solid fa-film"></i>
            </div>
            <div className="year-card-content">
              <span className="year-card-title">{yr} Hollywood Movies</span>
              <span className="year-card-sub">Browse {yr} Releases</span>
            </div>
            <div className="year-card-arrow">
              <i className="fa-solid fa-arrow-right"></i>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
