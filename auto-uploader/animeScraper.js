const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { R2Client } = require('./r2Client');
const { D1Client } = require('./d1Client');
const { cleanMovieTitle, isValidMovieTitle, buildMetadata } = require('./metadataHelper');
const { inspectR2Folder, generateEpisodeId } = require('./r2Scanner');
const { downloadAndSavePoster, downloadAndSaveEpisodePoster } = require('./posterDownloader');

let ffmpegStaticPath = null;
try {
  ffmpegStaticPath = require('ffmpeg-static');
} catch {
  ffmpegStaticPath = null;
}

const FFMPEG_BIN = (ffmpegStaticPath && fs.existsSync(ffmpegStaticPath)) ? ffmpegStaticPath : 'ffmpeg';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const HISTORY_FILE = path.join(__dirname, 'history.json');
const CATALOGS_DIR = path.join(__dirname, 'catalogs');
const TMP_DIR = path.join(__dirname, '.tmp');
const SOURCES_CACHE_FILE = path.join(CATALOGS_DIR, 'tamil_anime_sources.json');

[CATALOGS_DIR, TMP_DIR].forEach((dir) => {
  if (!fs.existsSync(dir)) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  }
});

let activeFfmpegProc = null;
let stopRequested = false;

function requestStopAnimePipeline() {
  stopRequested = true;
  if (activeFfmpegProc) {
    try { activeFfmpegProc.kill('SIGKILL'); } catch {}
  }
}

function resetStopAnimeFlag() {
  stopRequested = false;
  activeFfmpegProc = null;
}

function cleanupTmpDir() {
  try {
    if (!fs.existsSync(TMP_DIR)) return;
    for (const file of fs.readdirSync(TMP_DIR)) {
      try { fs.unlinkSync(path.join(TMP_DIR, file)); } catch {}
    }
  } catch {}
}

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;/g, "'")
    .replace(/&lsquo;/g, "'")
    .replace(/&rdquo;/g, '"')
    .replace(/&ldquo;/g, '"')
    .replace(/&ndash;/g, '-')
    .replace(/&mdash;/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugifyAnime(rawText = '') {
  return String(rawText)
    .toLowerCase()
    .replace(/\(\d{4}\)/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .trim() || `anime-${Date.now()}`;
}

function loadHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
    }
  } catch {}
  return { completedKeys: [] };
}

function saveHistory(history) {
  try {
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf8');
  } catch {}
}

function getCatalogFile(category = 'anime', year = '2026') {
  const cleanCat = (category || 'anime').toLowerCase().trim();
  if (cleanCat === 'anime' || cleanCat === 'tamil_anime' || cleanCat === 'tamil-anime') {
    return path.join(CATALOGS_DIR, 'tamil_anime.json');
  }
  const cleanYr = String(year || '2026').trim();
  return path.join(CATALOGS_DIR, `${cleanCat}_${cleanYr}.json`);
}

function loadCatalog(category = 'tamil', year = '2026') {
  try {
    const file = getCatalogFile(category, year);
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch {}
  return [];
}

function saveCatalog(catalog, category = 'tamil', year = '2026') {
  try {
    const file = getCatalogFile(category, year);
    fs.writeFileSync(file, JSON.stringify(catalog, null, 2), 'utf8');
  } catch {}
}

function loadAnimeSourcesCache() {
  try {
    if (fs.existsSync(SOURCES_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SOURCES_CACHE_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return {};
}

function saveAnimeSourcesCache(cache) {
  try {
    fs.writeFileSync(SOURCES_CACHE_FILE, JSON.stringify(cache || {}, null, 2), 'utf8');
  } catch {}
}

function parseEpisodeSelectionSpec(specStr = '') {
  const clean = String(specStr || '').trim();
  if (!clean || clean.toLowerCase() === 'all') return null;

  const epNumbers = new Set();
  const specificPairs = new Set();
  const tokens = clean.split(/[,\s]+/).map((t) => t.trim()).filter(Boolean);

  for (const token of tokens) {
    const seRange = token.match(/^s?(\d+)(?:e|x)(\d+)-s?(\d+)?(?:e|x)?(\d+)$/i);
    if (seRange) {
      const sNum = parseInt(seRange[1], 10);
      const startE = parseInt(seRange[2], 10);
      const endE = parseInt(seRange[4], 10);
      if (!Number.isNaN(sNum) && !Number.isNaN(startE) && !Number.isNaN(endE)) {
        const lo = Math.min(startE, endE);
        const hi = Math.max(startE, endE);
        for (let e = lo; e <= hi; e++) specificPairs.add(`${sNum}x${e}`);
      }
      continue;
    }

    const seSingle = token.match(/^s?(\d+)(?:e|x)(\d+)$/i);
    if (seSingle) {
      const sNum = parseInt(seSingle[1], 10);
      const eNum = parseInt(seSingle[2], 10);
      if (!Number.isNaN(sNum) && !Number.isNaN(eNum)) {
        specificPairs.add(`${sNum}x${eNum}`);
      }
      continue;
    }

    const rangeMatch = token.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      if (!Number.isNaN(start) && !Number.isNaN(end)) {
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        for (let n = lo; n <= hi; n++) epNumbers.add(n);
      }
      continue;
    }

    const epOnly = token.replace(/^e(?:p)?/i, '');
    if (/^\d+$/.test(epOnly)) {
      epNumbers.add(parseInt(epOnly, 10));
    }
  }

  if (epNumbers.size === 0 && specificPairs.size === 0) return null;
  return { raw: clean, epNumbers, specificPairs };
}

function matchesEpisodeSelection(ep, spec) {
  if (!spec) return true;
  const sNum = Number(ep?.seasonNumber) || 1;
  const eNum = Number(ep?.episodeNumber) || 1;
  return spec.specificPairs.has(`${sNum}x${eNum}`) || spec.epNumbers.has(eNum);
}

async function fetchTextWithRetry(url, headers = {}, retries = 4, timeoutMs = 25000) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    if (stopRequested) throw new Error('Pipeline stopped');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const reqHeaders = { 'User-Agent': UA, ...headers };
      if (attempt > 1) {
        reqHeaders.Connection = 'close';
      }
      const res = await fetch(url, {
        headers: reqHeaders,
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < retries && !stopRequested) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  const causeMsg = lastErr?.cause?.code || lastErr?.cause?.message || '';
  const finalMsg = causeMsg ? `${lastErr.message} (${causeMsg}) [${url}]` : `${lastErr?.message || 'fetch failed'} [${url}]`;
  throw new Error(finalMsg);
}

function normalizeListingRoot(sourceUrl = 'https://watchanimeworld.ro/language/tamil/') {
  try {
    const u = new URL(sourceUrl);
    let cleanPath = u.pathname.replace(/\/page\/\d+\/?$/i, '/');
    if (!cleanPath.endsWith('/')) cleanPath += '/';
    return `${u.origin}${cleanPath}`;
  } catch {
    return 'https://watchanimeworld.ro/language/tamil/';
  }
}

function buildAnimeListingPageUrl(rootUrl, pageNum) {
  if (pageNum <= 1) return rootUrl;
  return `${rootUrl.replace(/\/+$/, '')}/page/${pageNum}/`;
}

function parseListingPage(html, pageNum) {
  const articles = [...html.matchAll(/<article[^>]*>([\s\S]*?)<\/article>/gi)];
  const items = [];

  for (const m of articles) {
    const block = m[1];
    const href = block.match(/<a[^>]+href="([^"]+)"/i)?.[1]?.trim();
    const rawTitle = block.match(/<(?:h2|h3)[^>]*>([\s\S]*?)<\/(?:h2|h3)>/i)?.[1]?.replace(/<[^>]+>/g, '') || '';
    const title = decodeHtmlEntities(rawTitle);
    const imgMatch = block.match(/(?:data-src|src)="([^"]+)"/i)?.[1] || '';
    const posterThumb = imgMatch && !imgMatch.includes('noimg') ? imgMatch : '';
    const animeType = (block.match(/class="typez\s+([^"]+)"/i)?.[1] || 'TV').trim();

    if (href && title) {
      items.push({
        pageNum,
        rawTitle: title,
        cleanTitle: cleanMovieTitle(title) || title.replace(/[\\/:*?"<>|]/g, '').trim(),
        href,
        posterThumb,
        animeType
      });
    }
  }
  return items;
}

function detectTotalListingPages(html) {
  const nums = [];
  for (const m of html.matchAll(/class="[^"]*page-numbers[^"]*"[^>]*>(\d+)</gi)) {
    nums.push(parseInt(m[1], 10));
  }
  for (const m of html.matchAll(/\/page\/(\d+)\//gi)) {
    nums.push(parseInt(m[1], 10));
  }
  return nums.length > 0 ? Math.max(...nums) : 1;
}

function isGenericSeoText(text = '') {
  const s = String(text || '').toLowerCase();
  return (
    !s.trim() ||
    s.includes('watch full episodes') ||
    s.includes('watch streaming') ||
    s.includes('download free') ||
    s.includes('online free in hindi') ||
    s.includes('stream dubbed and subbed') ||
    s.includes('save internet quota')
  );
}

function parseSeriesPageDetails(html, item) {
  // 1. Poster (og:image -> .thumb img -> listing fallback)
  let posterUrl =
    html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i)?.[1] ||
    html.match(/class="thumb"[\s\S]*?<img[^>]+(?:data-src|src)="([^"]+)"/i)?.[1] ||
    item.posterThumb ||
    '';
  if (posterUrl.includes('noimg')) posterUrl = '';

  // 2. Genres strictly inside .genxed
  const genxedBlock = html.match(/class="genxed"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '';
  const genreMatches = [...genxedBlock.matchAll(/<a[^>]*>([^<]+)<\/a>/gi)].map((m) => decodeHtmlEntities(m[1]));
  const genres = genreMatches.length > 0 ? genreMatches.slice(0, 4).join(', ') : '';

  // 3. Studio / Network / Producers / Duration / Released year from .spe
  const speBlock = html.match(/<div class="spe">([\s\S]*?)<\/div>/i)?.[1] || '';
  const studioRaw = decodeHtmlEntities(
    speBlock.match(/<b>\s*(?:Studio|Studios|Director|Producer)\s*:?\s*<\/b>\s*([\s\S]*?)<\/span>/i)?.[1]?.replace(/<[^>]+>/g, '') || ''
  );
  const networkRaw = decodeHtmlEntities(
    speBlock.match(/<b>\s*Network\s*:?\s*<\/b>\s*([\s\S]*?)<\/span>/i)?.[1]?.replace(/<[^>]+>/g, '') || ''
  );
  const producersRaw = decodeHtmlEntities(
    speBlock.match(/<b>\s*Producers?\s*:?\s*<\/b>\s*([\s\S]*?)<\/span>/i)?.[1]?.replace(/<[^>]+>/g, '') || ''
  );
  const studio = studioRaw || networkRaw || '';
  const durationStr = decodeHtmlEntities(
    speBlock.match(/<b>\s*Duration\s*:?\s*<\/b>\s*([\s\S]*?)<\/span>/i)?.[1]?.replace(/<[^>]+>/g, '') || ''
  );
  const explicitReleased = decodeHtmlEntities(
    speBlock.match(/<b>\s*Released\s*:?\s*<\/b>\s*([\s\S]*?)<\/span>/i)?.[1]?.replace(/<[^>]+>/g, '') || ''
  );
  const datePublished = html.match(/itemprop="datePublished"\s+content="([^"]+)"/i)?.[1]?.slice(0, 10) || '';

  // 4. Real Synopsis from div.bixbox.synp / entry-content (ignoring SEO .mindesc/.desc boilerplate)
  const synpContainer =
    html.match(/<div class="bixbox synp">[\s\S]*?itemprop="description"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ||
    html.match(/class="entry-content"[^>]*itemprop="description"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ||
    '';
  const cleanSynpNoMindesc = synpContainer.replace(/<div class="mindesc"[\s\S]*?<\/div>/gi, '');
  const paragraphs = [...cleanSynpNoMindesc.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => decodeHtmlEntities(m[1].replace(/<[^>]+>/g, '')))
    .filter((p) => p && !/^\(source:/i.test(p) && !isGenericSeoText(p));
  const rawBlockText = decodeHtmlEntities(cleanSynpNoMindesc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  const storyCandidate = paragraphs[0] || (!isGenericSeoText(rawBlockText) ? rawBlockText : '');
  const story = storyCandidate ? storyCandidate.slice(0, 500) : '';

  // 5. Episodes from <div class="eplister"><ul><li ...>
  const eplisterSection = html.match(/<div class="eplister"[\s\S]*?<ul>([\s\S]*?)<\/ul>/i)?.[1] || html;
  const epLis = [...eplisterSection.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)];
  const parsedEpisodes = [];
  const seenHrefs = new Set();

  for (let idx = 0; idx < epLis.length; idx++) {
    const li = epLis[idx][1];
    const epHref = li.match(/<a[^>]+href="([^"]+)"/i)?.[1]?.trim();
    if (!epHref || epHref === '#' || seenHrefs.has(epHref)) continue;
    seenHrefs.add(epHref);

    const epNumText = decodeHtmlEntities(li.match(/class="epl-num"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '');
    const epTitleText = decodeHtmlEntities(li.match(/class="epl-title"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '');
    const epDateText = decodeHtmlEntities(li.match(/class="epl-date"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '');
    const epThumbAttr = li.match(/<img[^>]+(?:data-src|src)="([^"]+)"/i)?.[1] || '';

    let seasonNumber = 1;
    let episodeNumber = idx + 1;

    const sxMatch = epNumText.match(/^(\d+)\s*x\s*(\d+)/i);
    if (sxMatch) {
      seasonNumber = parseInt(sxMatch[1], 10) || 1;
      episodeNumber = parseInt(sxMatch[2], 10) || (idx + 1);
    } else {
      const urlSeMatch = epHref.match(/season-(\d+)-episode-(\d+)/i);
      if (urlSeMatch) {
        seasonNumber = parseInt(urlSeMatch[1], 10) || 1;
        episodeNumber = parseInt(urlSeMatch[2], 10) || (idx + 1);
      } else if (/^\d+$/.test(epNumText)) {
        episodeNumber = parseInt(epNumText, 10) || (idx + 1);
      }
    }

    // Shorten repetitive anime title prefix so episode list looks clean
    let shortEpTitle = epTitleText || `Episode ${episodeNumber}`;
    if (shortEpTitle.toLowerCase().startsWith(item.rawTitle.toLowerCase())) {
      const remainder = shortEpTitle.slice(item.rawTitle.length).replace(/^[\s:\-–]+/, '').trim();
      if (remainder) shortEpTitle = remainder;
    }

    parsedEpisodes.push({
      seasonNumber,
      episodeNumber,
      epTitle: shortEpTitle,
      epDate: epDateText,
      epThumb: epThumbAttr && !epThumbAttr.includes('noimg') ? epThumbAttr : '',
      href: epHref
    });
  }

  // Sort ascending: Season 1 Ep 1 -> Season N Ep M
  parsedEpisodes.sort((a, b) => {
    if (a.seasonNumber !== b.seasonNumber) return a.seasonNumber - b.seasonNumber;
    return a.episodeNumber - b.episodeNumber;
  });

  const releasedStr = explicitReleased || datePublished || parsedEpisodes[0]?.epDate || '';
  const releaseYear = releasedStr.match(/\b(19\d\d|20\d\d)\b/)?.[1] || '';
  const isMovie = item.animeType.toLowerCase() === 'movie' && parsedEpisodes.length <= 1;

  return {
    posterUrl,
    genres,
    studio,
    network: networkRaw,
    producers: producersRaw,
    durationStr,
    releasedStr,
    releaseYear,
    story,
    isMovie,
    episodes: parsedEpisodes
  };
}

async function fetchOmdbAnimeInfo(cleanTitle) {
  try {
    if (!cleanTitle) return null;
    const url = `http://www.omdbapi.com/?t=${encodeURIComponent(cleanTitle)}&apikey=trilogy`;
    const txt = await fetchTextWithRetry(url, {}, 2, 8000);
    const data = JSON.parse(txt);
    if (!data || data.Response !== 'True') return null;
    return {
      story: data.Plot && data.Plot !== 'N/A' ? data.Plot.trim() : '',
      genres: data.Genre && data.Genre !== 'N/A' ? data.Genre.trim() : '',
      director: data.Director && data.Director !== 'N/A' ? data.Director.trim() : '',
      starring: data.Actors && data.Actors !== 'N/A' ? data.Actors.trim() : '',
      released: data.Released && data.Released !== 'N/A' ? data.Released.trim() : '',
      runtime: data.Runtime && data.Runtime !== 'N/A' ? data.Runtime.trim() : ''
    };
  } catch {
    return null;
  }
}

/**
 * Lightweight thumbnail resolver for Stage 1: grabs episode thumbnail URL without resolving HLS video segments.
 */
async function resolveEpisodePosterUrl(epUrl) {
  try {
    const html = await fetchTextWithRetry(epUrl, {}, 2, 15000);
    const nekoMatch = [...html.matchAll(/<option value="([^"]+)"[^>]*>/gi)]
      .map((m) => {
        try {
          const decoded = Buffer.from(m[1], 'base64').toString('utf8');
          return decoded.match(/src=["']([^"']+)["']/i)?.[1] || '';
        } catch {
          return '';
        }
      })
      .find((src) => src.includes('player.nekomux.com/episode/'));

    if (nekoMatch) {
      const embedHtml = await fetchTextWithRetry(nekoMatch, { Referer: 'https://watchanimeworld.ro/' }, 2, 15000);
      const dataPoster = embedHtml.match(/data-poster="([^"]+)"/i)?.[1] || '';
      if (dataPoster) return dataPoster;
    }

    const ogImg = html.match(/<meta\s+property=["']og:image["']\s+content="([^"]+)"/i)?.[1] || '';
    if (ogImg && !ogImg.includes('noimg') && !ogImg.includes('logo')) return ogImg;
  } catch {}
  return '';
}

async function runWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < items.length && !stopRequested) {
        const idx = cursor++;
        results[idx] = await fn(items[idx], idx);
      }
    })
  );
  return results;
}

/**
 * Extract mirror iframes from an episode page and resolve HLS stream + Tamil audio track.
 */
async function resolveEpisodeTamilStream(epUrl, broadcast = console.log) {
  const html = await fetchTextWithRetry(epUrl);

  // 1. Collect all mirror options (<select class="mirror">)
  const mirrorEmbeds = [];
  for (const m of html.matchAll(/<option value="([^"]+)"[^>]*>([\s\S]*?)<\/option>/gi)) {
    const b64 = (m[1] || '').trim();
    const label = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ''));
    if (!b64) continue;
    try {
      const decoded = Buffer.from(b64, 'base64').toString('utf8');
      const src = decoded.match(/src=["']([^"']+)["']/i)?.[1];
      if (src) mirrorEmbeds.push({ label, src });
    } catch {}
  }

  // Also check any direct iframe on the episode page
  for (const m of html.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)) {
    const src = m[1];
    if (src && !mirrorEmbeds.some((x) => x.src === src)) {
      mirrorEmbeds.push({ label: 'Direct Iframe', src });
    }
  }

  // Prefer Nekomux (HD - Mega) first because it exposes unencrypted HLS + separate Tamil audio
  const neko = mirrorEmbeds.find((m) => m.src.includes('player.nekomux.com/episode/'));
  if (neko) {
    const embedHtml = await fetchTextWithRetry(neko.src, { Referer: 'https://watchanimeworld.ro/' });
    const dataSource = embedHtml.match(/data-source="([^"]+)"/i)?.[1] || `${neko.src.replace(/\/+$/, '')}/source`;
    const posterFromEmbed = embedHtml.match(/data-poster="([^"]+)"/i)?.[1] || '';

    const srcText = await fetchTextWithRetry(dataSource, { Referer: neko.src });
    const srcJson = JSON.parse(srcText);
    if (!srcJson || !srcJson.url) {
      throw new Error('Nekomux /source returned no HLS URL');
    }

    const masterUrl = srcJson.url;
    const masterTxt = await fetchTextWithRetry(masterUrl, { Referer: 'https://player.nekomux.com/' });
    const parsed = parseMasterM3u8ForTamil(masterTxt, masterUrl);
    if (!parsed) {
      return { playable: false, reason: 'No Tamil audio track found in master.m3u8' };
    }

    return {
      playable: true,
      server: 'nekomux',
      referer: 'https://player.nekomux.com/',
      posterUrl: posterFromEmbed,
      ...parsed
    };
  }

  // Fallback: check Default Server (wp-json/zpp/v1/play?id=...)
  const zpp = mirrorEmbeds.find((m) => m.src.includes('/wp-json/zpp/v1/play'));
  if (zpp) {
    const zppHtml = await fetchTextWithRetry(zpp.src, { Referer: epUrl });
    const hlsUrl = zppHtml.match(/var\s+SRC\s*=\s*"([^"]+)"/)?.[1]?.replace(/\\\//g, '/');
    if (hlsUrl) {
      const m3u8Txt = await fetchTextWithRetry(hlsUrl, { Referer: zpp.src });
      if (m3u8Txt.includes('#EXTM3U')) {
        const parsed = parseMasterM3u8ForTamil(m3u8Txt, hlsUrl);
        if (parsed) {
          return {
            playable: true,
            server: 'zpp',
            referer: zpp.src,
            posterUrl: '',
            ...parsed
          };
        }
      }
    }
    return { playable: false, reason: 'Default Server (ZPP) has no playable source' };
  }

  // Check if only Abyss exists
  const abyss = mirrorEmbeds.find((m) => m.src.includes('abyss'));
  if (abyss) {
    return { playable: false, reason: 'Only Abyss obfuscated embed available (no direct HLS stream)' };
  }

  return { playable: false, reason: 'No video server embeds found on episode page' };
}

/**
 * Parses an HLS master.m3u8 to select the highest-resolution video stream
 * and strictly isolate the Tamil audio track.
 */
function parseMasterM3u8ForTamil(masterTxt, masterUrl) {
  if (!masterTxt || !masterTxt.includes('#EXTM3U')) return null;

  // Single-level media playlist (no #EXT-X-STREAM-INF)
  if (!masterTxt.includes('#EXT-X-STREAM-INF')) {
    return {
      videoUrl: masterUrl,
      audioUrl: null,
      resolutionHeight: 720,
      qualityLabel: '720p'
    };
  }

  // Collect video variants and sort highest resolution first
  const lines = masterTxt.split(/\r?\n/);
  const variants = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const resMatch = line.match(/RESOLUTION=(\d+)x(\d+)/i);
      const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
      const height = resMatch ? parseInt(resMatch[2], 10) : 720;
      const bw = bwMatch ? parseInt(bwMatch[1], 10) : 0;
      const nextLine = (lines[i + 1] || '').trim();
      if (nextLine && !nextLine.startsWith('#')) {
        variants.push({
          height,
          bw,
          url: new URL(nextLine, masterUrl).toString()
        });
      }
    }
  }

  if (variants.length === 0) return null;
  variants.sort((a, b) => (b.height - a.height) || (b.bw - a.bw));
  const bestVideo = variants[0];

  // Collect audio tracks (#EXT-X-MEDIA:TYPE=AUDIO,...)
  const audioLines = lines.filter((l) => l.startsWith('#EXT-X-MEDIA:') && /TYPE=AUDIO/i.test(l));
  let audioUrl = null;

  if (audioLines.length > 0) {
    const tamilLine = audioLines.find((l) =>
      /LANGUAGE="ta"/i.test(l) || /NAME="[^"]*tamil[^"]*"/i.test(l)
    );

    if (!tamilLine) {
      // Multi-audio stream with NO Tamil track
      return null;
    }

    const uriMatch = tamilLine.match(/URI="([^"]+)"/i);
    if (uriMatch && uriMatch[1]) {
      audioUrl = new URL(uriMatch[1], masterUrl).toString();
    }
    // Note: if Tamil line has DEFAULT=YES and no URI="", Tamil is embedded directly inside bestVideo.url
  }

  const qualityLabel =
    bestVideo.height >= 1000 ? '1080P' : bestVideo.height >= 680 ? '720P' : '480P';

  return {
    videoUrl: bestVideo.url,
    audioUrl,
    resolutionHeight: bestVideo.height,
    qualityLabel,
    variants
  };
}

function formatDurationFromSeconds(totalSeconds) {
  const sec = Math.round(Number(totalSeconds) || 0);
  if (sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

/**
 * Remuxes HLS video + Tamil audio into a fast-start MP4 file using ffmpeg-static.
 */
async function remuxHlsToMp4({ videoUrl, audioUrl, referer, outputMp4Path, onProgress = () => {} }) {
  const hdrs = `Referer: ${referer}\r\nUser-Agent: ${UA}\r\n`;

  const runFfmpeg = (useBsf) => new Promise((resolve, reject) => {
    const args = ['-y', '-loglevel', 'info', '-headers', hdrs, '-i', videoUrl];
    if (audioUrl) {
      args.push('-headers', hdrs, '-i', audioUrl);
      args.push('-map', '0:v:0', '-map', '1:a:0');
    } else {
      args.push('-map', '0:v:0', '-map', '0:a:0?');
    }
    args.push('-c:v', 'copy', '-c:a', 'copy');
    if (useBsf) {
      args.push('-bsf:a', 'aac_adtstoasc');
    }
    args.push('-metadata:s:a:0', 'language=tam', '-movflags', '+faststart', outputMp4Path);

    const proc = spawn(FFMPEG_BIN, args, { windowsHide: true });
    activeFfmpegProc = proc;

    let totalDurationSec = 0;
    let stderrTail = '';

    proc.stderr.on('data', (chunk) => {
      const txt = chunk.toString();
      stderrTail = (stderrTail + txt).slice(-3000);

      if (!totalDurationSec) {
        const durMatch = txt.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
        if (durMatch) {
          totalDurationSec =
            parseInt(durMatch[1], 10) * 3600 +
            parseInt(durMatch[2], 10) * 60 +
            parseFloat(durMatch[3]);
        }
      }

      const timeMatch = txt.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (timeMatch && totalDurationSec > 0) {
        const curSec =
          parseInt(timeMatch[1], 10) * 3600 +
          parseInt(timeMatch[2], 10) * 60 +
          parseFloat(timeMatch[3]);
        const pct = Math.min(99, Math.round((curSec / totalDurationSec) * 100));
        const speedMatch = txt.match(/speed=\s*([^\s]+)/);
        onProgress({ percent: pct, speed: speedMatch ? `Mux ${speedMatch[1]}` : 'Muxing...' });
      }
    });

    proc.on('error', (err) => {
      activeFfmpegProc = null;
      reject(err);
    });

    proc.on('close', (code) => {
      activeFfmpegProc = null;
      if (stopRequested) {
        return reject(new Error('Stopped by user'));
      }
      if (code === 0 && fs.existsSync(outputMp4Path) && fs.statSync(outputMp4Path).size > 10000) {
        return resolve({
          size: fs.statSync(outputMp4Path).size,
          durationFormatted: formatDurationFromSeconds(totalDurationSec)
        });
      }
      reject(new Error(`ffmpeg exited with code ${code}: ${stderrTail.slice(-300)}`));
    });
  });

  try {
    return await runFfmpeg(true);
  } catch (err) {
    if (stopRequested) throw err;
    // Fallback without aac_adtstoasc if stream is already MP4 AAC
    if (err.message.includes('aac_adtstoasc') || err.message.includes('Error applying bitstream filter')) {
      return await runFfmpeg(false);
    }
    throw err;
  }
}

/**
 * Main Automated Pipeline for https://watchanimeworld.ro/language/tamil/
 */
async function startAnimePipeline(userConfig = {}, broadcast = console.log) {
  resetStopAnimeFlag();
  cleanupTmpDir();

  const history = loadHistory();
  const d1 = new D1Client();

  const {
    sourceUrl = 'https://watchanimeworld.ro/language/tamil/',
    year = '2026',
    category = 'anime',
    duplicatePolicy = 'skip',
    startPage = 1,
    customEndPage = null,
    autoAllPages = true,
    autoSyncD1 = true,
    idStartOffset = 1,
    urlMode = 'path',
    animePhaseMode = 'both',
    targetAnimeId = '',
    targetAnimeSlug = '',
    targetEpisodesSpec = ''
  } = userConfig;

  const rootListingUrl = normalizeListingRoot(sourceUrl);
  const rawCategory = (category || 'anime').toLowerCase().trim();
  // WatchAnimeWorld Tamil anime always routes to dedicated D1 table (tamil_anime) & R2 folder (anime/{slug}/)
  const useDedicatedAnimeStore = rawCategory === 'anime' || rawCategory === 'tamil_anime' || rootListingUrl.toLowerCase().includes('watchanimeworld.ro');
  const cleanCategory = useDedicatedAnimeStore ? 'anime' : rawCategory;
  const cleanYear = String(year || '2026').trim();
  const d1Table = useDedicatedAnimeStore ? 'tamil_anime' : `${cleanCategory}_${cleanYear}`;
  const idPrefix = useDedicatedAnimeStore ? 'tamil-anime' : `${cleanCategory}-${cleanYear}`;
  const r2RootFolder = useDedicatedAnimeStore ? 'anime/' : `${cleanCategory}/${cleanYear}/`;
  const r2 = new R2Client(userConfig);

  const epSelectionSpec = parseEpisodeSelectionSpec(targetEpisodesSpec);
  const cleanTargetId = String(targetAnimeId || '').trim();
  const cleanTargetSlug = slugifyAnime(targetAnimeSlug || '');
  const isSingleAnimeMode = Boolean(cleanTargetId || cleanTargetSlug);

  const stats = {
    currentPage: 1,
    totalPages: 1,
    totalMoviesProcessed: 0,
    totalMoviesEstimated: 0,
    uploadedFilesCount: 0,
    skippedFilesCount: 0,
    failedFilesCount: 0,
    currentMovieTitle: '',
    activeQuality: '',
    status: 'Running'
  };

  broadcast('stats', stats);
  broadcast('log', '==================================================');
  broadcast('log', '🐉 WatchAnimeWorld 2-Stage Tamil Auto-Pipeline Initialized');
  broadcast('log', `Mode: ${animePhaseMode}${isSingleAnimeMode ? ` | Single Anime Target: ${cleanTargetId || cleanTargetSlug}` : ''}${epSelectionSpec ? ` | Episodes: ${epSelectionSpec.raw}` : ''} | Target R2: ${r2RootFolder}{anime-folder}/{file} | D1: ${d1Table}`);
  broadcast('log', `FFmpeg Binary: ${FFMPEG_BIN}`);
  broadcast('log', '==================================================');

  try {
    // 0. Ensure root anime folder marker exists in R2
    await r2.createFolder(r2RootFolder).catch(() => {});
    // 1. Fetch existing D1 catalog so we preserve IDs and already-uploaded URLs
    broadcast('log', `[D1 CHECK] Fetching existing records from "${d1Table}" to preserve IDs & uploaded URLs...`);
    const existingD1List = await d1.getMovies(d1Table);
    const existingByTitle = new Map();
    let maxExistingIdNum = 0;

    if (Array.isArray(existingD1List)) {
      for (const rec of existingD1List) {
        if (!rec || !rec.id) continue;
        if (rec.title) {
          existingByTitle.set(slugifyAnime(rec.title), rec);
        }
        const numMatch = String(rec.id).match(/(\d+)$/);
        if (numMatch) {
          const n = parseInt(numMatch[1], 10);
          if (n > maxExistingIdNum) maxExistingIdNum = n;
        }
      }
    }

    const safeIdStart = Math.max(parseInt(idStartOffset, 10) || 1, maxExistingIdNum + 1);
    broadcast('log', `[D1 CHECK] Found ${existingD1List.length} existing records in "${d1Table}". New items start at #${String(safeIdStart).padStart(5, '0')}.`);

    const localCatalog = loadCatalog(cleanCategory, cleanYear);
    const sourcesCache = loadAnimeSourcesCache();
    let plannedItems = [];

    // Fast path for Single Anime Upload when source href is already cached
    if (isSingleAnimeMode) {
      const findMatchingRecord = () => {
        const allRecs = [...(Array.isArray(existingD1List) ? existingD1List : []), ...(Array.isArray(localCatalog) ? localCatalog : [])];
        return allRecs.find((rec) => {
          if (!rec) return false;
          if (cleanTargetId && rec.id === cleanTargetId) return true;
          if (cleanTargetSlug && rec.title && slugifyAnime(rec.title) === cleanTargetSlug) return true;
          return false;
        }) || null;
      };

      const matchedRec = findMatchingRecord();
      const targetSlug = matchedRec?.title ? slugifyAnime(matchedRec.title) : cleanTargetSlug;
      let cachedSource = targetSlug ? sourcesCache[targetSlug] : null;
      if (!cachedSource && cleanTargetId) {
        cachedSource = Object.values(sourcesCache).find((s) => s && s.id === cleanTargetId) || null;
      }

      if (cachedSource && cachedSource.href) {
        const resolvedId = matchedRec?.id || cachedSource.id || cleanTargetId || `${idPrefix}-${String(safeIdStart).padStart(5, '0')}`;
        const resolvedTitle = matchedRec?.title || cachedSource.cleanTitle;
        const resolvedSlug = slugifyAnime(resolvedTitle || cachedSource.cleanTitle);
        plannedItems = [{
          id: resolvedId,
          cleanTitle: resolvedTitle,
          rawTitle: cachedSource.rawTitle || resolvedTitle,
          href: cachedSource.href,
          animeType: cachedSource.animeType || (matchedRec?.contentType === 'movie' ? 'Movie' : 'Series'),
          posterThumb: cachedSource.posterThumb || '',
          pageNum: cachedSource.pageNum || 1,
          folderSlug: resolvedSlug,
          isSeriesHint: (matchedRec?.contentType || cachedSource.animeType || 'series').toLowerCase() !== 'movie',
          existingRecord: matchedRec || null
        }];
        stats.totalPages = 1;
        stats.totalMoviesEstimated = 1;
        broadcast('stats', stats);
        broadcast('log', `[SINGLE ANIME CACHE HIT] Fast-targeting "${resolvedTitle}" (${resolvedId}) without rescanning all pages.`);
      }
    }

    if (plannedItems.length === 0) {
      // 2. Discover pages & Tamil anime listings
      const firstPageUrl = buildAnimeListingPageUrl(rootListingUrl, 1);
      const firstHtml = await fetchTextWithRetry(firstPageUrl);
      let detectedTotalPages = detectTotalListingPages(firstHtml);
      if (!autoAllPages && customEndPage && parseInt(customEndPage, 10) > 0) {
        detectedTotalPages = parseInt(customEndPage, 10);
      }

      const firstPageNum = Math.max(1, parseInt(startPage, 10) || 1);
      const lastPageNum = Math.max(firstPageNum, detectedTotalPages);
      stats.totalPages = lastPageNum;
      broadcast('stats', stats);

      broadcast('log', `\n[DISCOVERY] Scanning Tamil Anime Pages ${firstPageNum} to ${lastPageNum}...`);

      const discoveredItems = [];
      const seenUrls = new Set();

      for (let p = firstPageNum; p <= lastPageNum; p++) {
        if (stopRequested) break;
        const pageUrl = buildAnimeListingPageUrl(rootListingUrl, p);
        broadcast('log', `  -> Scanning Page ${p}/${lastPageNum}: ${pageUrl}`);
        try {
          const pageHtml = (p === 1) ? firstHtml : await fetchTextWithRetry(pageUrl);
          const itemsOnPage = parseListingPage(pageHtml, p);

          for (const item of itemsOnPage) {
            if (!seenUrls.has(item.href) && item.cleanTitle && item.cleanTitle.length >= 1) {
              seenUrls.add(item.href);
              discoveredItems.push({
                ...item,
                folderSlug: slugifyAnime(item.cleanTitle),
                isSeriesHint: item.animeType.toLowerCase() !== 'movie'
              });
            }
          }
          if (p < lastPageNum) {
            await new Promise((r) => setTimeout(r, 250));
          }
        } catch (pageErr) {
          broadcast('log', `  [WARN] Page ${p} scan skipped: ${pageErr.message}`);
        }
      }

      const totalItems = discoveredItems.length;
      broadcast('log', `\n✓ Discovered ${totalItems} Tamil anime & movie titles across ${lastPageNum} pages.`);

      // Assign IDs cleanly: reuse matching D1 ID if present, otherwise assign safeIdStart..N in reverse order
      let nextNewSeq = safeIdStart;
      const reversedDiscovery = [...discoveredItems].reverse(); // oldest on last page first
      plannedItems = reversedDiscovery.map((item) => {
        const existingMatch = existingByTitle.get(item.folderSlug);
        const assignedId = existingMatch
          ? existingMatch.id
          : `${idPrefix}-${String(nextNewSeq++).padStart(5, '0')}`;
        return { ...item, id: assignedId, existingRecord: existingMatch || null };
      });

      // Persist WatchAnimeWorld source URLs locally for instant future Single-Anime uploads
      plannedItems.forEach((p) => {
        sourcesCache[p.folderSlug] = {
          id: p.id,
          cleanTitle: p.cleanTitle,
          rawTitle: p.rawTitle,
          href: p.href,
          animeType: p.animeType,
          posterThumb: p.posterThumb || '',
          pageNum: p.pageNum
        };
      });
      saveAnimeSourcesCache(sourcesCache);

      if (isSingleAnimeMode) {
        const singleFiltered = plannedItems.filter((p) =>
          (cleanTargetId && p.id === cleanTargetId) ||
          (cleanTargetSlug && p.folderSlug === cleanTargetSlug)
        );
        if (singleFiltered.length === 0) {
          throw new Error(`Selected anime (${cleanTargetId || cleanTargetSlug}) was not found on WatchAnimeWorld.`);
        }
        plannedItems = singleFiltered;
        broadcast('log', `[SINGLE ANIME MATCHED] Targeting "${plannedItems[0].cleanTitle}" (${plannedItems[0].id}) only.`);
      }

      stats.totalMoviesEstimated = plannedItems.length;
      broadcast('stats', stats);
    }

    broadcast('catalog-init', plannedItems.map((p) => ({
      id: p.id,
      title: p.cleanTitle,
      type: cleanCategory,
      contentType: p.isSeriesHint ? 'series' : 'movie',
      status: 'Queued',
      pageNum: p.pageNum
    })));

    // Seed catalog file safely with existing D1 + local records
    const catalogMap = new Map();
    if (Array.isArray(existingD1List)) {
      existingD1List.forEach((rec) => {
        if (rec && rec.id) catalogMap.set(rec.id, rec);
      });
    }
    localCatalog.forEach((rec) => {
      if (rec && rec.id && !catalogMap.has(rec.id)) catalogMap.set(rec.id, rec);
    });

    const stagedQueue = [];

    // =========================================================================
    // STAGE 1: EXTRACT ALL ANIME & MOVIES FULL DATA + POSTERS + INNER EPISODES & IMAGES -> D1
    // =========================================================================
    if (animePhaseMode !== 'upload_only') {
      broadcast('log', `\n[STAGE 1/2] Extracting FULL metadata, posters & inner episode images for all ${plannedItems.length} titles...`);

      for (let i = 0; i < plannedItems.length; i++) {
        if (stopRequested) {
          broadcast('log', '[SYSTEM] Pipeline stopped during Stage 1.');
          break;
        }

        const item = plannedItems[i];
        stats.totalMoviesProcessed = i + 1;
        stats.currentMovieTitle = item.cleanTitle;
        stats.currentPage = item.pageNum;
        broadcast('stats', stats);

        broadcast('log', `  [DATA ${i + 1}/${plannedItems.length}] (${item.id}) "${item.cleanTitle}" [${item.animeType}]`);
        broadcast('movie-update', { id: item.id, status: 'Scanning Links' });

        let animeHtml;
        try {
          animeHtml = await fetchTextWithRetry(item.href);
        } catch (err) {
          broadcast('log', `    [WARN] Could not load anime page: ${err.message}`);
          stats.failedFilesCount++;
          broadcast('stats', stats);
          continue;
        }

        const details = parseSeriesPageDetails(animeHtml, item);
        const targetPrefix = useDedicatedAnimeStore
          ? `anime/${item.folderSlug}/`
          : `${cleanCategory}/${cleanYear}/${item.folderSlug}/`;
        await r2.createFolder(targetPrefix).catch(() => {});

        const savedPosterName = await downloadAndSavePoster(
          details.posterUrl,
          cleanCategory,
          cleanYear,
          item.cleanTitle,
          'https://watchanimeworld.ro'
        );

        const existingR2 = await inspectR2Folder(r2, targetPrefix, urlMode, !details.isMovie, item.folderSlug).catch(() => null);

        const episodeImgMap = new Map();
        if (!details.isMovie && details.episodes.length > 0) {
          await runWithConcurrency(details.episodes, 4, async (ep) => {
            const epImgKey = ep.seasonNumber > 1 ? `s${ep.seasonNumber}e${ep.episodeNumber}` : ep.episodeNumber;
            const epImageLocal = path.join(
              __dirname, '..', 'public', 'src', 'images', cleanCategory, cleanYear, item.folderSlug, `${epImgKey}.jpg`
            );
            let relImgPath = `${item.folderSlug}/${epImgKey}.jpg`;
            if (!(fs.existsSync(epImageLocal) && fs.statSync(epImageLocal).size > 1000)) {
              const thumbUrl = ep.epThumb || (await resolveEpisodePosterUrl(ep.href)) || details.posterUrl;
              if (thumbUrl) {
                relImgPath = await downloadAndSaveEpisodePoster(
                  thumbUrl, cleanCategory, cleanYear, item.folderSlug, epImgKey, 'https://watchanimeworld.ro'
                );
              }
            }
            episodeImgMap.set(`${ep.seasonNumber}x${ep.episodeNumber}`, relImgPath);
          });
        }

        const fullRecord = await buildFullAnimeRecord({
          item,
          details,
          existingR2,
          cleanCategory,
          cleanYear,
          savedPosterName,
          episodeImgMap,
          existingRecord: catalogMap.get(item.id) || item.existingRecord
        });

        catalogMap.set(fullRecord.id, fullRecord);
        saveCatalog(Array.from(catalogMap.values()), cleanCategory, cleanYear);

        if (autoSyncD1) {
          try {
            await d1.saveMovie(d1Table, fullRecord);
            const readyEps = (fullRecord.episodes || []).filter((e) => e.clickurl && e.clickurl.trim()).length;
            broadcast('log', `    [D1 SYNCED] ${fullRecord.id} "${fullRecord.title}" -> ${details.isMovie ? 'Movie' : `${readyEps}/${fullRecord.episodes.length} Eps Ready`}`);
            broadcast('movie-update', { id: fullRecord.id, status: readyEps > 0 ? 'Synced D1' : 'Queued', data: fullRecord });
          } catch (syncErr) {
            broadcast('log', `    [D1 WARN] Metadata sync failed for ${fullRecord.id}: ${syncErr.message}`);
          }
        }

        stagedQueue.push({ item, details, targetPrefix, savedPosterName, record: fullRecord, existingR2 });
      }
      broadcast('log', `\n✓ [STAGE 1/2 COMPLETE] Extracted full data, inner episodes & images for ${stagedQueue.length} anime/movies!`);
    } else {
      broadcast('log', `\n[STAGE 2 PREP] Resuming R2 uploads from existing catalog (${plannedItems.length} titles)...`);
      for (const item of plannedItems) {
        if (stopRequested) break;
        const targetPrefix = useDedicatedAnimeStore
          ? `anime/${item.folderSlug}/`
          : `${cleanCategory}/${cleanYear}/${item.folderSlug}/`;
        let details = null;
        try {
          const animeHtml = await fetchTextWithRetry(item.href);
          details = parseSeriesPageDetails(animeHtml, item);
        } catch {
          continue;
        }
        const existingR2 = await inspectR2Folder(r2, targetPrefix, urlMode, !details.isMovie, item.folderSlug).catch(() => null);
        const existingRecord = catalogMap.get(item.id) || item.existingRecord;
        const savedPosterName = existingRecord?.image || `${item.cleanTitle.replace(/[\\/:*?"<>|]/g, '')}.jpg`;
        const fullRecord = await buildFullAnimeRecord({
          item,
          details,
          existingR2,
          cleanCategory,
          cleanYear,
          savedPosterName,
          episodeImgMap: new Map(),
          existingRecord
        });
        stagedQueue.push({ item, details, targetPrefix, savedPosterName, record: fullRecord, existingR2 });
      }
    }

    if (animePhaseMode === 'metadata_only' || stopRequested) {
      broadcast('log', `\n🎉 [STAGE 1 FINISHED] All anime/movies, inner episodes & images saved cleanly.`);
      return;
    }

    // =========================================================================
    // STAGE 2: EXTRACT VIDEO STREAMS -> REMUX MP4 -> UPLOAD TO R2 -> UPDATE D1
    // =========================================================================
    broadcast('log', `\n[STAGE 2/2] Extracting video streams & uploading to Cloudflare R2 for ${stagedQueue.length} titles...`);

    for (let i = 0; i < stagedQueue.length; i++) {
      if (stopRequested) {
        broadcast('log', '[SYSTEM] Pipeline stopped by user.');
        break;
      }

      const { item, details, targetPrefix, record: movieRecord, existingR2 } = stagedQueue[i];
      stats.totalMoviesProcessed = i + 1;
      stats.totalMoviesEstimated = stagedQueue.length;
      stats.currentMovieTitle = item.cleanTitle;
      stats.currentPage = item.pageNum;
      broadcast('stats', stats);

      broadcast('log', `\n--------------------------------------------------`);
      broadcast('log', `[UPLOAD ${i + 1}/${stagedQueue.length}] (${item.id}) "${item.cleanTitle}" [${item.animeType}]`);
      broadcast('movie-update', { id: item.id, status: 'Scanning Links', data: movieRecord });

      let uploadedInThisAnime = 0;

      for (let epIdx = 0; epIdx < details.episodes.length; epIdx++) {
        if (stopRequested) break;
        const ep = details.episodes[epIdx];
        if (!details.isMovie && epSelectionSpec && !matchesEpisodeSelection(ep, epSelectionSpec)) {
          continue;
        }
        const sStr = String(ep.seasonNumber).padStart(2, '0');
        const eStr = String(ep.episodeNumber).padStart(2, '0');

        const targetFilename = details.isMovie
          ? `${item.cleanTitle} HD.mp4`
          : `${item.cleanTitle} S${sStr} E${eStr}.mp4`;
        const fullKey = `${targetPrefix}${targetFilename}`;
        const finalUrlValue = urlMode === 'cdn'
          ? `${r2.mediaBase}/${fullKey.replace(/^\/+/, '')}`
          : fullKey;

        const targetEpRecord = !details.isMovie && Array.isArray(movieRecord.episodes)
          ? movieRecord.episodes.find((r) => Number(r.seasonNumber) === ep.seasonNumber && Number(r.episodeNumber) === ep.episodeNumber)
          : null;

        const alreadyInR2 = details.isMovie
          ? Boolean((existingR2 && existingR2.count > 0) || (movieRecord.p720 && movieRecord.p720.trim()))
          : Boolean(
              (targetEpRecord && targetEpRecord.clickurl && targetEpRecord.clickurl.trim()) ||
              (existingR2 && existingR2.episodes && existingR2.episodes.some((r) =>
                (r.seasonNumber === ep.seasonNumber && r.episodeNumber === ep.episodeNumber) ||
                (r.rawKey && r.rawKey.toLowerCase().includes(`s${sStr} e${eStr}`.toLowerCase()))
              )) ||
              history.completedKeys.includes(fullKey)
            );

        if (alreadyInR2 && duplicatePolicy !== 'replace') {
          broadcast('log', `  [R2 HIT] ${targetFilename} already in R2 -> Skipping`);
          stats.skippedFilesCount++;
          broadcast('stats', stats);
          continue;
        }

        let streamInfo;
        try {
          streamInfo = await resolveEpisodeTamilStream(ep.href, broadcast);
        } catch (err) {
          broadcast('log', `  [FAIL] S${sStr}E${eStr} stream lookup error: ${err.message}`);
          stats.failedFilesCount++;
          broadcast('stats', stats);
          continue;
        }

        if (!streamInfo.playable) {
          broadcast('log', `  [SKIP] S${sStr}E${eStr}: ${streamInfo.reason}`);
          stats.failedFilesCount++;
          broadcast('stats', stats);
          continue;
        }

        const safeTmpName = `${item.folderSlug}_s${sStr}e${eStr}_${Date.now()}.mp4`;
        const tmpFilePath = path.join(TMP_DIR, safeTmpName);

        try {
          broadcast('log', `  [TAMIL HLS] Downloading & muxing ${targetFilename} (${streamInfo.qualityLabel})...`);
          broadcast('progress', {
            title: item.cleanTitle,
            file: `Muxing ${targetFilename}`,
            percent: 0,
            speed: 'Starting FFmpeg...'
          });

          const muxResult = await remuxHlsToMp4({
            videoUrl: streamInfo.videoUrl,
            audioUrl: streamInfo.audioUrl,
            referer: streamInfo.referer,
            outputMp4Path: tmpFilePath,
            onProgress: (p) => {
              broadcast('progress', {
                title: item.cleanTitle,
                file: `Muxing ${targetFilename}`,
                percent: Math.round(p.percent * 0.5),
                speed: p.speed
              });
            }
          });

          broadcast('log', `  [R2 UPLOAD] Uploading ${targetFilename} (${(muxResult.size / (1024 * 1024)).toFixed(1)} MB) to R2...`);

          const uploadRes = await r2.uploadFileMultipart({
            filePath: tmpFilePath,
            category: cleanCategory,
            year: useDedicatedAnimeStore ? '' : cleanYear,
            flatFolder: useDedicatedAnimeStore,
            movieFolder: item.folderSlug,
            filename: targetFilename,
            contentType: 'video/mp4',
            duplicatePolicy,
            onProgress: (p) => {
              broadcast('progress', {
                title: item.cleanTitle,
                file: `Uploading ${targetFilename}`,
                percent: 50 + Math.round(p.percent * 0.5),
                speed: p.speed
              });
            }
          });

          const storedUrl = uploadRes.key
            ? (urlMode === 'cdn' ? `${r2.mediaBase}/${uploadRes.key.replace(/^\/+/, '')}` : uploadRes.key)
            : finalUrlValue;
          const sizeFormatted = `${(muxResult.size / (1024 * 1024)).toFixed(2)} MB`;

          if (details.isMovie) {
            movieRecord.p720 = storedUrl;
            if (muxResult.durationFormatted) movieRecord.duration = muxResult.durationFormatted;
          } else if (targetEpRecord) {
            targetEpRecord.clickurl = storedUrl;
            targetEpRecord.rawKey = uploadRes.key || fullKey;
            targetEpRecord.filename = targetFilename;
            targetEpRecord.sizeFormatted = sizeFormatted;
            if (muxResult.durationFormatted) targetEpRecord.duration = muxResult.durationFormatted;
          }

          if (uploadRes.skipped) {
            stats.skippedFilesCount++;
            broadcast('log', `  [R2 SKIP] ${targetFilename} already exists in R2`);
          } else {
            stats.uploadedFilesCount++;
            uploadedInThisAnime++;
            broadcast('log', `  [SUCCESS] ✓ Uploaded ${uploadRes.key || fullKey}`);
          }

          if (!history.completedKeys.includes(fullKey)) {
            history.completedKeys.push(fullKey);
            saveHistory(history);
          }
          broadcast('stats', stats);
        } catch (err) {
          broadcast('log', `  [ERROR] S${sStr}E${eStr} failed: ${err.message}`);
          stats.failedFilesCount++;
          broadcast('stats', stats);
        } finally {
          try {
            if (fs.existsSync(tmpFilePath)) fs.unlinkSync(tmpFilePath);
          } catch {}
        }

        catalogMap.set(movieRecord.id, movieRecord);
        saveCatalog(Array.from(catalogMap.values()), cleanCategory, cleanYear);

        if (autoSyncD1 && uploadedInThisAnime > 0) {
          try {
            await d1.saveMovie(d1Table, movieRecord);
            broadcast('log', `  [D1 SYNCED] ✓ Updated ${movieRecord.id} (${targetFilename})`);
            broadcast('movie-update', { id: item.id, status: 'Synced D1', data: movieRecord });
          } catch {}
        }
      }

      if (uploadedInThisAnime === 0 && movieRecord) {
        catalogMap.set(movieRecord.id, movieRecord);
        saveCatalog(Array.from(catalogMap.values()), cleanCategory, cleanYear);
        if (autoSyncD1) {
          await d1.saveMovie(d1Table, movieRecord).catch(() => {});
        }
        broadcast('movie-update', { id: item.id, status: 'Synced D1', data: movieRecord });
      }
    }

    broadcast('log', `\n🎉 [ANIME PIPELINE FINISHED]`);
    broadcast('log', `Uploaded: ${stats.uploadedFilesCount} | Skipped: ${stats.skippedFilesCount} | Failed/Unplayable: ${stats.failedFilesCount}`);
  } catch (err) {
    broadcast('log', `[FATAL] Anime pipeline error: ${err.message}`);
  } finally {
    resetStopAnimeFlag();
    stats.status = 'Idle';
    broadcast('stats', stats);
    broadcast('status', 'Idle');
  }
}

async function buildFullAnimeRecord({
  item,
  details,
  existingR2,
  cleanCategory,
  cleanYear,
  savedPosterName,
  episodeImgMap,
  existingRecord
}) {
  const effectiveYear = details.releaseYear || cleanYear;
  const needsExternalInfo = !details.story || !details.genres || !details.studio;
  const omdbInfo = needsExternalInfo ? await fetchOmdbAnimeInfo(item.cleanTitle) : null;

  const enriched = await buildMetadata({
    title: item.cleanTitle,
    year: effectiveYear,
    category: cleanCategory,
    language: 'Tamil',
    isSeries: !details.isMovie,
    downloadPageInfo: {
      duration: details.durationStr || omdbInfo?.runtime || (details.isMovie ? '01:30:00 min' : `${details.episodes.length} Episodes`)
    }
  });

  const cleanStory = details.story || omdbInfo?.story || (!isGenericSeoText(enriched.story) ? enriched.story : '') || `${item.cleanTitle} — Watch full episodes dubbed in Tamil HD.`;
  const resolvedCategory = details.genres || omdbInfo?.genres || enriched.category || 'Animation, Action';
  const resolvedDirector = details.studio || omdbInfo?.director || enriched.director || 'Anime Studio';
  const resolvedStarring = omdbInfo?.starring || details.producers || enriched.starring || `${item.cleanTitle} Cast`;
  const resolvedRelease = details.releasedStr || omdbInfo?.released || enriched.release;

  if (details.isMovie) {
    const firstKey = existingR2?.sources?.p1080 || existingR2?.sources?.p720 || existingR2?.sources?.p360 || existingRecord?.p720 || '';
    return {
      id: item.id,
      title: item.cleanTitle,
      image: savedPosterName || existingRecord?.image || enriched.image,
      release: resolvedRelease,
      language: 'Tamil',
      year: cleanYear,
      category: resolvedCategory,
      duration: details.durationStr || omdbInfo?.runtime || existingRecord?.duration || enriched.duration,
      director: resolvedDirector,
      starring: resolvedStarring,
      story: cleanStory,
      p360: existingR2?.sources?.p360 || existingRecord?.p360 || '',
      p720: existingR2?.sources?.p720 || existingRecord?.p720 || firstKey,
      p1080: existingR2?.sources?.p1080 || existingRecord?.p1080 || '',
      created_at: existingRecord?.created_at || enriched.created_at,
      status: 'active',
      type: cleanCategory,
      contentType: 'movie',
      episodes: []
    };
  }

  const prevEps = Array.isArray(existingRecord?.episodes) ? existingRecord.episodes : [];
  const r2Eps = Array.isArray(existingR2?.episodes) ? existingR2.episodes : [];

  const mergedEpisodes = (details.episodes || []).map((ep) => {
    const sNum = Number(ep.seasonNumber) || 1;
    const eNum = Number(ep.episodeNumber) || 1;
    const epImgKey = sNum > 1 ? `s${sNum}e${eNum}` : eNum;
    const key = `${sNum}x${eNum}`;

    const matchedR2 = r2Eps.find(
      (r) =>
        (Number(r.seasonNumber) === sNum && Number(r.episodeNumber) === eNum) ||
        (r.rawKey && r.rawKey.toLowerCase().includes(`s${String(sNum).padStart(2, '0')} e${String(eNum).padStart(2, '0')}`.toLowerCase()))
    );
    const matchedPrev = prevEps.find(
      (p) => Number(p.seasonNumber) === sNum && Number(p.episodeNumber) === eNum
    );

    const clickurl = matchedR2?.clickurl || matchedPrev?.clickurl || '';
    const rawKey = matchedR2?.rawKey || matchedPrev?.rawKey || '';
    const filename = matchedR2?.filename || matchedPrev?.filename || '';
    const sizeFormatted = matchedR2?.sizeFormatted || matchedPrev?.sizeFormatted || '';

    return {
      episodeId: matchedR2?.episodeId || matchedPrev?.episodeId || generateEpisodeId(sNum, eNum),
      seasonNumber: sNum,
      episodeNumber: eNum,
      title: ep.epTitle || matchedPrev?.title || `Episode ${eNum}`,
      image: episodeImgMap.get(key) || matchedPrev?.image || `${item.folderSlug}/${epImgKey}.jpg`,
      duration: matchedPrev?.duration || details.durationStr || '24m',
      epDate: ep.epDate || '',
      clickurl,
      rawKey,
      filename,
      sizeFormatted
    };
  });

  return {
    id: item.id,
    title: item.cleanTitle,
    image: savedPosterName || existingRecord?.image || enriched.image,
    release: resolvedRelease,
    language: 'Tamil',
    year: cleanYear,
    category: resolvedCategory,
    duration: `${mergedEpisodes.length} Episodes`,
    director: resolvedDirector,
    starring: resolvedStarring,
    story: cleanStory,
    p360: '',
    p720: '',
    p1080: '',
    created_at: existingRecord?.created_at || enriched.created_at,
    status: 'active',
    type: cleanCategory,
    contentType: 'series',
    episodes: mergedEpisodes
  };
}

module.exports = {
  startAnimePipeline,
  requestStopAnimePipeline,
  _internals: {
    detectTotalListingPages,
    parseListingPage,
    parseSeriesPageDetails,
    resolveEpisodeTamilStream,
    parseMasterM3u8ForTamil,
    isGenericSeoText,
    buildFullAnimeRecord,
    parseEpisodeSelectionSpec,
    matchesEpisodeSelection
  }
};
