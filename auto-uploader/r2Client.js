const fs = require('fs');
const path = require('path');

let config = {};
try {
  config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
} catch (e) {
  config = {
    r2WorkerBase: 'https://api-uploder.akatsuki-pvt-ltd.workers.dev',
    r2MediaBase: 'https://api-download.akatsuki-pvt-ltd.workers.dev',
    r2Token: 'VIP_SECURE_TOKEN_2026'
  };
}

class R2Client {
  constructor(customConfig = {}) {
    this.apiBase = (customConfig.r2WorkerBase || config.r2WorkerBase || 'https://api-uploder.akatsuki-pvt-ltd.workers.dev').replace(/\/+$/, '');
    this.mediaBase = (customConfig.r2MediaBase || config.r2MediaBase || 'https://api-download.akatsuki-pvt-ltd.workers.dev').replace(/\/+$/, '');
    this.token = customConfig.r2Token || config.r2Token || 'VIP_SECURE_TOKEN_2026';
  }

  getHeaders(extra = {}) {
    const headers = {
      Accept: 'application/json',
      ...extra
    };
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    return headers;
  }

  async createFolder(prefix) {
    const cleanPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;
    const res = await fetch(`${this.apiBase}/create-folder`, {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefix: cleanPrefix })
    });
    return res.json().catch(() => ({ success: true }));
  }

  async listObjects(prefix = '', delimiter = '/') {
    const res = await fetch(`${this.apiBase}/list-objects`, {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefix, delimiter, limit: 1000 })
    });
    if (!res.ok) {
      throw new Error(`Failed to list objects: HTTP ${res.status}`);
    }
    return res.json();
  }

  async getObjectDetails(key) {
    const res = await fetch(`${this.apiBase}/object-details`, {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ key })
    });
    return res.json().catch(() => ({ success: false }));
  }

  /**
   * Upload from URL directly via Cloudflare Worker into R2.
   * Uses standard streaming put which completes in 10-30s.
   */
  async uploadFromUrl({ url, prefix = '', filename = '', duplicatePolicy = 'replace', signal }) {
    const endpoint = `${this.apiBase}/upload-from-url`;
    const cleanPrefix = prefix ? (prefix.endsWith('/') ? prefix : `${prefix}/`) : '';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 900000); // 15 min timeout

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: this.getHeaders({
          'Content-Type': 'application/json'
        }),
        body: JSON.stringify({
          url: url.trim(),
          prefix: cleanPrefix,
          filename: filename.trim(),
          duplicatePolicy
        }),
        signal: signal || controller.signal
      });

      clearTimeout(timeout);

      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success === false) {
        throw new Error(data.error || `HTTP ${response.status}: Upload failed`);
      }

      return data;
    } catch (err) {
      clearTimeout(timeout);
      throw err;
    }
  }

  /**
   * Multipart upload of a local file directly into Cloudflare R2 via worker.js
   * (/create-upload -> /upload-part -> /complete-upload).
   * Streams in 10MB chunks with zero full-file RAM buffering and auto-abort on failure.
   */
  async uploadFileMultipart({
    filePath,
    category,
    year,
    movieFolder,
    filename,
    flatFolder = false,
    contentType = 'video/mp4',
    duplicatePolicy = 'replace',
    chunkSizeBytes = 10 * 1024 * 1024,
    onProgress = () => {}
  }) {
    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    if (!fileSize || fileSize <= 0) {
      throw new Error(`Cannot upload empty file: ${filePath}`);
    }

    const createRes = await fetch(`${this.apiBase}/create-upload`, {
      method: 'POST',
      headers: this.getHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        category,
        year: flatFolder ? '' : String(year || ''),
        movieFolder,
        filename,
        flatFolder: Boolean(flatFolder),
        fileSize,
        contentType,
        duplicatePolicy: duplicatePolicy === 'skip' ? 'reject' : duplicatePolicy
      })
    });

    const createData = await createRes.json().catch(() => ({}));
    if (createRes.status === 409 && createData.code === 'DUPLICATE_KEY') {
      const fallbackKey = flatFolder
        ? `${category}/${movieFolder}/${filename}`
        : `${category}/${year}/${movieFolder}/${filename}`;
      return {
        success: true,
        skipped: true,
        key: createData.existingKey || fallbackKey,
        size: fileSize
      };
    }

    if (!createRes.ok || !createData.success || !createData.uploadId) {
      throw new Error(createData.error || `create-upload failed (HTTP ${createRes.status})`);
    }

    const { uploadId, key } = createData;
    const totalParts = Math.ceil(fileSize / chunkSizeBytes);
    const parts = [];
    const startTime = Date.now();
    let uploadedBytes = 0;

    const fd = fs.openSync(filePath, 'r');
    try {
      for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
        const offset = (partNumber - 1) * chunkSizeBytes;
        const length = Math.min(chunkSizeBytes, fileSize - offset);
        const buffer = Buffer.allocUnsafe(length);
        let bytesReadTotal = 0;
        while (bytesReadTotal < length) {
          const n = fs.readSync(fd, buffer, bytesReadTotal, length - bytesReadTotal, offset + bytesReadTotal);
          if (n <= 0) break;
          bytesReadTotal += n;
        }
        const payload = bytesReadTotal === length ? buffer : buffer.subarray(0, bytesReadTotal);

        let partResult = null;
        let lastErr = null;
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const partUrl = `${this.apiBase}/upload-part?key=${encodeURIComponent(key)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`;
            const partRes = await fetch(partUrl, {
              method: 'POST',
              headers: this.getHeaders({ 'Content-Type': 'application/octet-stream' }),
              body: payload
            });
            const partJson = await partRes.json().catch(() => ({}));
            if (!partRes.ok || !partJson.success || !partJson.etag) {
              throw new Error(partJson.error || `Part ${partNumber} failed (HTTP ${partRes.status})`);
            }
            partResult = partJson;
            break;
          } catch (err) {
            lastErr = err;
            if (attempt < 3) {
              await new Promise((r) => setTimeout(r, 1000 * attempt));
            }
          }
        }

        if (!partResult) {
          throw lastErr || new Error(`Failed uploading part ${partNumber}`);
        }

        parts.push({ partNumber: partResult.partNumber, etag: partResult.etag });
        uploadedBytes += bytesReadTotal;

        const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
        const speedBps = Math.round(uploadedBytes / elapsedSec);
        const speedMB = (speedBps / (1024 * 1024)).toFixed(2) + ' MB/s';
        const percent = Math.min(99, Math.round((uploadedBytes / fileSize) * 100));
        onProgress({ loaded: uploadedBytes, total: fileSize, percent, speed: speedMB });
      }

      const compRes = await fetch(`${this.apiBase}/complete-upload`, {
        method: 'POST',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ key, uploadId, parts })
      });
      const compData = await compRes.json().catch(() => ({}));
      if (!compRes.ok || !compData.success) {
        throw new Error(compData.error || `complete-upload failed (HTTP ${compRes.status})`);
      }

      onProgress({ loaded: fileSize, total: fileSize, percent: 100, speed: 'Done' });
      return {
        success: true,
        key: compData.key || key,
        size: compData.size || fileSize,
        etag: compData.etag
      };
    } catch (err) {
      await fetch(`${this.apiBase}/abort-upload`, {
        method: 'POST',
        headers: this.getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ key, uploadId })
      }).catch(() => {});
      throw err;
    } finally {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

module.exports = { R2Client };
