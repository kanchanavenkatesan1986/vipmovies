/**
 * Unified Single-Unit R2 Storage & API Configuration
 * Synchronizes User-Side Media CDN, Admin File Manager / Ads Config,
 * and Local Auto-Uploader from a single Worker Base URL.
 */

export const DEFAULT_WORKER_BASE_URL = 'https://vip-files.ellayaff.workers.dev';
export const DEFAULT_MEDIA_BASE_URL = `${DEFAULT_WORKER_BASE_URL}/media`;
export const DEFAULT_MOVIES_API_BASE = 'https://api-movies.akatsuki-pvt-ltd.workers.dev';
export const DEFAULT_AUTO_UPLOADER_URL = 'http://localhost:3456';
export const DEFAULT_UPLOAD_TOKEN = 'VIP_SECURE_TOKEN_2026';

const SETTINGS_STORAGE_KEY = 'vip_upload_settings';
const TOKEN_STORAGE_KEY = 'vip_upload_api_token';

const LEGACY_HOSTS = [
  'akatsuki-pvt-ltd.workers.dev',
  'vip-uplouder.ellayaff.workers.dev',
  'api-uploud',
  'media.vipmovies.in'
];

function isLegacyR2Url(url) {
  if (!url || typeof url !== 'string') return false;
  return LEGACY_HOSTS.some((h) => url.includes(h));
}

export function cleanBaseUrl(url, fallback = DEFAULT_WORKER_BASE_URL) {
  const raw = (typeof url === 'string' && url.trim()) ? url.trim() : fallback;
  return raw.replace(/\/+$/, '');
}

export function deriveMediaBaseUrl(workerBaseUrl) {
  return `${cleanBaseUrl(workerBaseUrl, DEFAULT_WORKER_BASE_URL)}/media`;
}

export function getStorageConfig() {
  const envWorker =
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_UPLOAD_API_BASE) || '';
  const envMedia =
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_MEDIA_BASE_URL) || '';
  const envApi =
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_BASE_URL) || '';
  const envToken =
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_UPLOAD_API_TOKEN) || '';

  let stored = {};
  let storedToken = '';
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) stored = JSON.parse(raw) || {};
    storedToken = localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {}

  let workerBaseUrl = stored.workerBaseUrl || stored.apiBase || envWorker || DEFAULT_WORKER_BASE_URL;
  if (isLegacyR2Url(workerBaseUrl)) {
    workerBaseUrl = DEFAULT_WORKER_BASE_URL;
  }
  workerBaseUrl = cleanBaseUrl(workerBaseUrl, DEFAULT_WORKER_BASE_URL);

  const customMediaOverride = Boolean(stored.customMediaOverride);
  let mediaBaseUrl = stored.mediaBaseUrl || envMedia || deriveMediaBaseUrl(workerBaseUrl);
  if (isLegacyR2Url(mediaBaseUrl)) {
    mediaBaseUrl = deriveMediaBaseUrl(workerBaseUrl);
  }
  if (!customMediaOverride && !stored.mediaBaseUrl && !envMedia) {
    mediaBaseUrl = deriveMediaBaseUrl(workerBaseUrl);
  }
  mediaBaseUrl = cleanBaseUrl(mediaBaseUrl, deriveMediaBaseUrl(workerBaseUrl));

  const apiBaseUrl = cleanBaseUrl(stored.apiBaseUrl || envApi || DEFAULT_MOVIES_API_BASE, DEFAULT_MOVIES_API_BASE);
  const autoUploaderUrl = cleanBaseUrl(stored.autoUploaderUrl || DEFAULT_AUTO_UPLOADER_URL, DEFAULT_AUTO_UPLOADER_URL);
  const uploaderToken = String(stored.uploaderToken || '').trim();
  const r2Token = (stored.r2Token || storedToken || envToken || DEFAULT_UPLOAD_TOKEN).trim();
  const urlMode = stored.urlMode === 'cdn' ? 'cdn' : 'path';

  return {
    workerBaseUrl,
    apiBase: workerBaseUrl,
    mediaBaseUrl,
    customMediaOverride,
    apiBaseUrl,
    autoUploaderUrl,
    uploaderToken,
    r2Token,
    urlMode
  };
}

export function saveStorageConfig(partial = {}) {
  const current = getStorageConfig();
  const workerBaseUrl = cleanBaseUrl(
    partial.workerBaseUrl ?? partial.apiBase ?? current.workerBaseUrl,
    DEFAULT_WORKER_BASE_URL
  );
  const customMediaOverride = partial.customMediaOverride !== undefined
    ? Boolean(partial.customMediaOverride)
    : current.customMediaOverride;

  const mediaBaseUrl = customMediaOverride
    ? cleanBaseUrl(partial.mediaBaseUrl ?? current.mediaBaseUrl, deriveMediaBaseUrl(workerBaseUrl))
    : deriveMediaBaseUrl(workerBaseUrl);

  const apiBaseUrl = cleanBaseUrl(partial.apiBaseUrl ?? current.apiBaseUrl, DEFAULT_MOVIES_API_BASE);
  const autoUploaderUrl = cleanBaseUrl(partial.autoUploaderUrl ?? current.autoUploaderUrl, DEFAULT_AUTO_UPLOADER_URL);
  const uploaderToken = String(partial.uploaderToken ?? current.uploaderToken ?? '').trim();
  const r2Token = String(partial.r2Token ?? current.r2Token ?? DEFAULT_UPLOAD_TOKEN).trim() || DEFAULT_UPLOAD_TOKEN;
  const urlMode = (partial.urlMode ?? current.urlMode) === 'cdn' ? 'cdn' : 'path';

  const next = {
    workerBaseUrl,
    apiBase: workerBaseUrl,
    mediaBaseUrl,
    customMediaOverride,
    apiBaseUrl,
    autoUploaderUrl,
    uploaderToken,
    r2Token,
    urlMode,
    updatedAt: new Date().toISOString()
  };

  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    localStorage.setItem(TOKEN_STORAGE_KEY, r2Token);
  } catch {}

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent('vip_storage_config_updated', { detail: next }));
    } catch {}
  }

  return next;
}

export function resetStorageConfig() {
  return saveStorageConfig({
    workerBaseUrl: DEFAULT_WORKER_BASE_URL,
    mediaBaseUrl: DEFAULT_MEDIA_BASE_URL,
    customMediaOverride: false,
    apiBaseUrl: DEFAULT_MOVIES_API_BASE,
    autoUploaderUrl: DEFAULT_AUTO_UPLOADER_URL,
    r2Token: DEFAULT_UPLOAD_TOKEN,
    urlMode: 'path'
  });
}

/**
 * Saves storage config locally (User-Side + Admin) AND pushes to:
 *  1. Local Auto-Uploader server (updates auto-uploader/config.json)
 *  2. Unified Cloudflare Worker (/admin/storage-config -> R2 system/storage_config.json)
 */
export async function syncStorageConfigEverywhere(partial = {}) {
  const saved = saveStorageConfig(partial);
  const results = {
    saved,
    local: true,
    autoUploader: { ok: false, status: 'offline' },
    worker: { ok: false, status: 'unreachable' }
  };

  // 1. Push to local or cloud Auto-Uploader server (e.g. localhost:3456 or Hugging Face Space)
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    const upHeaders = { 'Content-Type': 'application/json' };
    if (saved.uploaderToken) {
      upHeaders['Authorization'] = `Bearer ${saved.uploaderToken}`;
    }
    const upRes = await fetch(`${saved.autoUploaderUrl}/api/storage-config`, {
      method: 'POST',
      headers: upHeaders,
      body: JSON.stringify({
        r2WorkerBase: saved.workerBaseUrl,
        r2MediaBase: saved.mediaBaseUrl,
        r2Token: saved.r2Token,
        urlMode: saved.urlMode
      }),
      signal: controller.signal
    });
    clearTimeout(t);
    if (upRes.ok) {
      results.autoUploader = { ok: true, status: 'synced' };
    } else {
      results.autoUploader = { ok: false, status: `HTTP ${upRes.status}` };
    }
  } catch {
    results.autoUploader = { ok: false, status: 'offline' };
  }

  // 2. Persist in R2 via Unified Worker
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    const wRes = await fetch(`${saved.workerBaseUrl}/admin/storage-config`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${saved.r2Token}`
      },
      body: JSON.stringify({
        workerBaseUrl: saved.workerBaseUrl,
        mediaBaseUrl: saved.mediaBaseUrl,
        customMediaOverride: saved.customMediaOverride,
        urlMode: saved.urlMode
      }),
      signal: controller.signal
    });
    clearTimeout(t);
    if (wRes.ok) {
      results.worker = { ok: true, status: 'synced' };
    } else {
      results.worker = { ok: false, status: `HTTP ${wRes.status}` };
    }
  } catch {
    results.worker = { ok: false, status: 'unreachable' };
  }

  return results;
}
