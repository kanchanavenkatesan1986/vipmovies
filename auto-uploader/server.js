const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');
const fs = require('fs');
const { startPipeline, stopPipeline } = require('./scraper');
const { D1Client } = require('./d1Client');
const { R2Client } = require('./r2Client');
const { inspectR2Folder, MEDIA_BASE } = require('./r2Scanner');
const { cleanMovieTitle, isValidMovieTitle, buildMetadata } = require('./metadataHelper');
const { downloadAndSavePoster } = require('./posterDownloader');

process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT_EXCEPTION]', err.message || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED_REJECTION]', reason && reason.message ? reason.message : reason);
});

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

let config = {};
try {
  config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
} catch (e) {
  config = { port: 3456 };
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/posters', express.static(path.join(__dirname, 'posters')));
app.use('/tamil', express.static(path.join(__dirname, '..', 'tamil')));
app.use('/hollywood', express.static(path.join(__dirname, '..', 'hollywood')));
app.use('/anime', express.static(path.join(__dirname, '..', 'anime')));
app.use('/src/images', express.static(path.join(__dirname, '..', 'public', 'src', 'images')));

function resolveCatalogTarget(categoryOrTable, year = '2026') {
  const raw = String(categoryOrTable || 'tamil').toLowerCase().trim();
  if (raw === 'anime' || raw === 'tamil_anime' || raw === 'tamil-anime') {
    return {
      category: 'anime',
      year: String(year || '2026').trim(),
      table: 'tamil_anime',
      r2Prefix: 'anime/',
      idPrefix: 'tamil-anime',
      catalogFile: path.join(__dirname, 'catalogs', 'tamil_anime.json')
    };
  }
  const cat = raw.includes('_') ? raw.split('_')[0] : raw;
  const yr = raw.includes('_') ? (raw.split('_')[1] || String(year || '2026').trim()) : String(year || '2026').trim();
  return {
    category: cat,
    year: yr,
    table: `${cat}_${yr}`,
    r2Prefix: `${cat}/${yr}/`,
    idPrefix: `${cat}-${yr}`,
    catalogFile: path.join(__dirname, 'catalogs', `${cat}_${yr}.json`)
  };
}

let activeClients = [];

wss.on('connection', (ws) => {
  activeClients.push(ws);
  ws.send(JSON.stringify({ type: 'log', data: '[SYSTEM] Connected to VIP Movies Auto-Uploader & Catalog Engine.' }));

  const catFile = path.join(__dirname, 'catalogs', 'tamil_2026.json');
  const catPath = fs.existsSync(catFile) ? catFile : path.join(__dirname, 'movies_catalog_2026.json');
  if (fs.existsSync(catPath)) {
    try {
      const catalog = JSON.parse(fs.readFileSync(catPath, 'utf8'));
      ws.send(JSON.stringify({ type: 'catalog-init', data: catalog }));
    } catch (e) {}
  }

  ws.on('message', (msgStr) => {
    try {
      const msg = JSON.parse(msgStr);
      if (msg.type === 'get-catalog') {
        const resolved = resolveCatalogTarget(msg.category || 'tamil', msg.year || '2026');
        if (fs.existsSync(resolved.catalogFile)) {
          const list = JSON.parse(fs.readFileSync(resolved.catalogFile, 'utf8'));
          ws.send(JSON.stringify({ type: 'catalog-init', data: list }));
        } else if (resolved.category === 'anime') {
          ws.send(JSON.stringify({ type: 'catalog-init', data: [] }));
        }
      }
    } catch (e) {}
  });

  ws.on('close', () => {
    activeClients = activeClients.filter((c) => c !== ws);
  });
});

function broadcast(type, data) {
  if (type === 'log') {
    console.log(`[${new Date().toLocaleTimeString()}] ${data}`);
  }

  const payload = JSON.stringify({
    type,
    data,
    timestamp: new Date().toLocaleTimeString()
  });

  activeClients.forEach((client) => {
    if (client.readyState === 1) {
      try {
        client.send(payload);
      } catch (e) {}
    }
  });
}

app.post('/api/start', (req, res) => {
  const userConfig = { ...config, ...req.body };
  broadcast('status', 'Running');
  broadcast('log', '[SYSTEM] Automation pipeline started...');

  startPipeline(userConfig, broadcast).catch((err) => {
    broadcast('log', `[ERROR] Pipeline exception: ${err.message}`);
  });

  res.json({ success: true, message: 'Automation initiated' });
});

app.post('/api/stop', (req, res) => {
  stopPipeline();
  broadcast('status', 'Stopping');
  broadcast('log', '[SYSTEM] Stop signal sent. Completing current item and halting.');
  res.json({ success: true, message: 'Stopping automation' });
});

app.get('/api/catalog', (req, res) => {
  const { category, year = '2026', table } = req.query;
  const lookupKey = table || category;

  if (lookupKey) {
    const resolved = resolveCatalogTarget(lookupKey, year);
    if (fs.existsSync(resolved.catalogFile)) {
      try {
        return res.json(JSON.parse(fs.readFileSync(resolved.catalogFile, 'utf8')));
      } catch (e) {}
    }
    if (resolved.category === 'anime') {
      return res.json([]);
    }
  }

  const targetCategory = category || (table ? table.split('_')[0] : null);
  const catPath = path.join(__dirname, 'movies_catalog_2026.json');
  try {
    if (fs.existsSync(catPath)) {
      const full = JSON.parse(fs.readFileSync(catPath, 'utf8'));
      if (targetCategory) {
        return res.json(full.filter(i => (i.type === targetCategory || i.id.startsWith(targetCategory))));
      }
      return res.json(full);
    }
  } catch (e) {}
  res.json([]);
});

/**
 * Scan R2 Bucket Directly & Auto-Populate Catalog
 * Reads exact .mp4 video files, builds clean title schema,
 * sets file paths only, and updates D1 database + local catalog.
 */
app.post('/api/scan-r2-catalog', async (req, res) => {
  const { category = 'hollywood', year = '2026', urlMode = 'path', autoSyncD1 = true } = req.body;
  const resolved = resolveCatalogTarget(category, year);
  const prefix = resolved.r2Prefix;
  const table = resolved.table;

  broadcast('log', `[R2 BULK SCAN] Scanning all folders in Cloudflare R2 under "${prefix}" (D1: ${table})...`);
  broadcast('status', 'Running');

  try {
    const r2 = new R2Client();
    const d1 = new D1Client();
    const rootRes = await r2.listObjects(prefix);
    const folders = rootRes.folders || [];

    broadcast('log', `[R2 BULK SCAN] Discovered ${folders.length} folders in R2! Mapping titles...`);

    const dbMovies = await d1.getMovies(table);
    const catPath = fs.existsSync(resolved.catalogFile)
      ? resolved.catalogFile
      : (resolved.category === 'anime' ? resolved.catalogFile : path.join(__dirname, 'movies_catalog_2026.json'));
    let catalog = [];
    if (fs.existsSync(catPath)) {
      try { catalog = JSON.parse(fs.readFileSync(catPath, 'utf8')); } catch (e) {}
    }
    const catalogMap = new Map(catalog.map(m => [m.id, m]));

    let processedCount = 0;
    let syncedCount = 0;

    for (let i = 0; i < folders.length; i++) {
      const f = folders[i];
      const folderSlug = f.name.replace(/\/$/, '');
      const folderPrefix = f.prefix;

      const r2Data = await inspectR2Folder(r2, folderPrefix, urlMode, false, folderSlug);
      if (!r2Data || r2Data.count === 0) continue;

      processedCount++;

      const matchingDb = dbMovies.find(m => {
        const titleSlug = (m.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        return titleSlug.includes(folderSlug) || folderSlug.includes(titleSlug);
      });

      const rawName = matchingDb?.title || f.name.replace(/-/g, ' ');
      const cleanTitle = cleanMovieTitle(rawName); // ONLY CLEAN TITLE! NO YEAR!
      const id = matchingDb?.id || `${resolved.idPrefix}-${String(processedCount).padStart(5, '0')}`;

      const savedPosterName = await downloadAndSavePoster(null, resolved.category, year, cleanTitle);

      const enriched = await buildMetadata({
        title: cleanTitle,
        year,
        category: resolved.category,
        language: 'Tamil',
        isSeries: r2Data.isSeries,
        downloadPageInfo: { duration: r2Data.isSeries ? `${r2Data.episodes.length} Episodes` : '02:00:00 min' }
      });

      const record = {
        id,
        title: cleanTitle, // ONLY MOVIE NAME! NO YEARS OR EXTRA TEXT!
        image: savedPosterName || enriched.image,
        release: matchingDb?.release || enriched.release,
        language: 'Tamil',
        year,
        category: matchingDb?.category || enriched.category,
        duration: r2Data.isSeries ? `${r2Data.episodes.length} Episodes` : (matchingDb?.duration || enriched.duration),
        director: matchingDb?.director || enriched.director,
        starring: matchingDb?.starring || enriched.starring,
        story: matchingDb?.story || enriched.story,
        p360: r2Data.sources.p360 || '',
        p720: r2Data.sources.p720 || '',
        p1080: r2Data.sources.p1080 || '',
        created_at: matchingDb?.created_at || enriched.created_at,
        status: 'active',
        type: resolved.category,
        contentType: r2Data.isSeries ? 'series' : 'movie',
        episodes: r2Data.episodes || []
      };

      catalogMap.set(id, record);
      broadcast('movie-update', { id, status: 'Stored R2', data: record });

      broadcast('log', `  [MAPPED ${processedCount}] ${id} -> "${record.title}" (${r2Data.isSeries ? `${r2Data.episodes.length} Ep` : 'Movie Sources'})`);

      if (autoSyncD1) {
        try {
          await d1.saveMovie(table, record);
          syncedCount++;
          broadcast('movie-update', { id, status: 'Synced D1', data: record });
        } catch (err) {
          broadcast('log', `  [D1 WARN] Failed to sync ${id}: ${err.message}`);
        }
      }
    }

    const updatedCatalog = Array.from(catalogMap.values());
    const catDir = path.dirname(resolved.catalogFile);
    if (!fs.existsSync(catDir)) fs.mkdirSync(catDir, { recursive: true });
    fs.writeFileSync(resolved.catalogFile, JSON.stringify(updatedCatalog, null, 2), 'utf8');

    broadcast('status', 'Idle');
    broadcast('log', `\n[R2 BULK SCAN COMPLETE] Successfully mapped ${processedCount} titles from R2! Synced: ${syncedCount}`);
    res.json({ success: true, processed: processedCount, synced: syncedCount });
  } catch (err) {
    broadcast('status', 'Idle');
    broadcast('log', `[R2 BULK SCAN ERROR] ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

/**
 * CLEAN 0 & FULL REPLACE SYNC:
 * Wipes table to 0, then pastes freshly ordered 00001..N records
 * STRICT FILTER: ONLY pastes records belonging to that table's category!
 */
app.post('/api/sync-d1-replace', async (req, res) => {
  const { table = 'tamil_2026' } = req.body;
  const resolved = resolveCatalogTarget(table);
  const category = resolved.category;

  let catalog = [];
  if (fs.existsSync(resolved.catalogFile)) {
    try {
      catalog = JSON.parse(fs.readFileSync(resolved.catalogFile, 'utf8'));
    } catch (e) {}
  } else if (category !== 'anime') {
    const legacyPath = path.join(__dirname, 'movies_catalog_2026.json');
    if (fs.existsSync(legacyPath)) {
      try {
        catalog = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
      } catch (e) {}
    }
  }

  // STRICT FILTER: ONLY take records matching this category! NEVER mix Hollywood, Tamil, or Anime!
  const filteredCatalog = catalog.filter(i => {
    const itemType = (i.type || '').toLowerCase();
    const itemId = (i.id || '').toLowerCase();
    const catMatch = category === 'anime'
      ? (itemType === 'anime' || itemId.startsWith('tamil-anime') || itemId.startsWith('anime-'))
      : (itemType === category || itemId.startsWith(category));
    const isReal = isValidMovieTitle(i.title);
    return catMatch && isReal;
  });

  if (filteredCatalog.length === 0) {
    return res.status(400).json({ error: `No valid records found for table "${table}". Run pipeline first.` });
  }

  try {
    const d1 = new D1Client();
    broadcast('log', `\n======================================================`);
    broadcast('log', `[D1 REPLACE ALL] Clean 0 & Full Table Replace for "${resolved.table}"`);
    broadcast('log', `Target: ONLY ${category.toUpperCase()} records (${filteredCatalog.length} items). Cross-category records strictly excluded!`);
    broadcast('log', `======================================================`);

    const result = await d1.clearAndReplaceTable(resolved.table, filteredCatalog, (msg) => {
      broadcast('log', `[D1 REPLACE] ${msg}`);
    });

    broadcast('log', `[D1 REPLACE COMPLETE] ✓ Table "${resolved.table}" cleanly re-populated with ${result.count} pure ${category} records!`);
    res.json({ success: true, count: result.count, table: resolved.table });
  } catch (err) {
    broadcast('log', `[D1 REPLACE ERROR] ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Clean & Purge Foreign/Dirty Records from a Table
 */
app.post('/api/clean-dirty-records', async (req, res) => {
  const { table = 'tamil_2026' } = req.body;
  const resolved = resolveCatalogTarget(table);
  const category = resolved.category;
  const d1 = new D1Client();

  broadcast('log', `[D1 CLEAN DIRTY] Scanning "${resolved.table}" for foreign or junk records...`);
  try {
    const list = await d1.getMovies(resolved.table);
    const dirty = list.filter(i => {
      const itemId = String(i.id || '').toLowerCase();
      const validPrefix = category === 'anime'
        ? (itemId.startsWith('tamil-anime') || itemId.startsWith('anime-') || String(i.type || '').toLowerCase() === 'anime')
        : itemId.startsWith(category);
      return !validPrefix || !isValidMovieTitle(i.title);
    });

    broadcast('log', `[D1 CLEAN DIRTY] Found ${dirty.length} dirty/foreign records to purge from "${resolved.table}".`);
    let deleted = 0;
    for (const item of dirty) {
      await d1.deleteMovie(resolved.table, item.id);
      deleted++;
    }
    broadcast('log', `[D1 CLEAN DIRTY COMPLETE] ✓ Purged ${deleted} dirty records from "${resolved.table}".`);
    res.json({ success: true, purged: deleted, remaining: list.length - deleted });
  } catch (err) {
    broadcast('log', `[D1 CLEAN DIRTY ERROR] ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get Comprehensive Table Stats & Record Preview
 */
app.get('/api/table-stats/:table', async (req, res) => {
  const { table } = req.params;
  const d1 = new D1Client();
  try {
    const list = await d1.getMovies(table);
    if (!Array.isArray(list)) return res.json({ count: 0, movies: 0, series: 0, episodes: 0, records: [] });

    let moviesCount = 0;
    let seriesCount = 0;
    let totalEpisodes = 0;

    list.forEach(item => {
      let eps = [];
      if (Array.isArray(item.episodes)) eps = item.episodes;
      else if (typeof item.episodes === 'string') {
        try { eps = JSON.parse(item.episodes); } catch {}
      }

      if (item.contentType === 'series' || eps.length > 0) {
        seriesCount++;
        totalEpisodes += eps.length;
      } else {
        moviesCount++;
      }
    });

    res.json({
      table,
      count: list.length,
      movies: moviesCount,
      series: seriesCount,
      totalEpisodes,
      records: list
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/history', (req, res) => {
  const histPath = path.join(__dirname, 'history.json');
  try {
    if (fs.existsSync(histPath)) {
      return res.json(JSON.parse(fs.readFileSync(histPath, 'utf8')));
    }
  } catch (e) {}
  res.json({ completedKeys: [] });
});

app.post('/api/history/clear', (req, res) => {
  const histPath = path.join(__dirname, 'history.json');
  try {
    fs.writeFileSync(histPath, JSON.stringify({ completedKeys: [] }, null, 2), 'utf8');
    broadcast('log', '[SYSTEM] Upload history reset.');
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

const PORT = config.port || 3456;
server.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🚀 VIP Movies Auto-Uploader & Catalog Engine is running!`);
  console.log(`👉 Open Dashboard: http://localhost:${PORT}`);
  console.log(`======================================================\n`);
});
