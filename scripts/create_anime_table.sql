-- Migration: Create separate tamil_anime table for automated Tamil Anime uploads
-- Run on Cloudflare D1:
-- npx wrangler d1 execute tvk-movies --file=./scripts/create_anime_table.sql --remote

CREATE TABLE IF NOT EXISTS tamil_anime (
  id TEXT PRIMARY KEY,
  title TEXT,
  image TEXT,
  release TEXT,
  language TEXT,
  year TEXT,
  category TEXT,
  duration TEXT,
  director TEXT,
  starring TEXT,
  story TEXT,
  p360 TEXT,
  p720 TEXT,
  p1080 TEXT,
  created_at TEXT,
  status TEXT DEFAULT 'active',
  type TEXT DEFAULT 'anime',
  contentType TEXT DEFAULT 'series',
  episodes TEXT DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_tamil_anime_status ON tamil_anime(status);
CREATE INDEX IF NOT EXISTS idx_tamil_anime_year ON tamil_anime(year);

