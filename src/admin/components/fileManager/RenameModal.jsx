import React, { useEffect, useState } from 'react';
import { formatBytes, sanitizeFilename, sanitizeMovieFolder } from '../../services/fileManager/fileManagerUtils';

export default function RenameModal({
  isOpen,
  target, // { type: 'file' | 'folder', item: object }
  onClose,
  onRename
}) {
  const [newName, setNewName] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen && target) {
      if (target.type === 'folder') {
        setNewName(target.item.name || '');
      } else {
        setNewName(target.item.filename || '');
      }
      setError(null);
    } else {
      setNewName('');
    }
  }, [isOpen, target]);

  if (!isOpen || !target) return null;

  const isFolder = target.type === 'folder';
  const originalName = isFolder ? (target.item.name || '') : (target.item.filename || '');
  const origExtMatch = !isFolder ? originalName.match(/\.[0-9a-z]{1,6}$/i) : null;
  const origExt = origExtMatch ? origExtMatch[0] : '';

  const buildResolvedFileName = (raw) => {
    let clean = sanitizeFilename(raw);
    if (!clean) return '';
    // Preserve original extension if user edited filename without typing an extension
    if (origExt && !/\.[0-9a-z]{1,6}$/i.test(clean)) {
      clean = `${clean}${origExt}`;
    }
    return clean;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (isFolder) {
      const clean = sanitizeMovieFolder(newName);
      if (!clean) {
        setError('Invalid folder name');
        return;
      }
      const parentPrefix = target.item.parentPrefix || '';
      const newPrefix = `${parentPrefix}${clean}/`;

      if (newPrefix === target.item.prefix) {
        setError('New folder name is identical to the current folder.');
        return;
      }

      setLoading(true);
      try {
        await onRename(target.item.prefix, newPrefix, 'folder');
        onClose();
      } catch (err) {
        setError(err.message || 'Rename failed');
      } finally {
        setLoading(false);
      }
    } else {
      const clean = buildResolvedFileName(newName);
      if (!clean || clean === '.' || clean === '..') {
        setError('Invalid filename. Please enter a valid filename.');
        return;
      }

      const parts = target.item.key.split('/');
      parts.pop();
      const parentDir = parts.length > 0 ? parts.join('/') + '/' : '';
      const newKey = `${parentDir}${clean}`;

      if (newKey === target.item.key) {
        setError('New filename is identical to the current filename.');
        return;
      }

      setLoading(true);
      try {
        await onRename(target.item.key, newKey, 'file', { size: target.item.size });
        onClose();
      } catch (err) {
        setError(err.message || 'Rename failed');
      } finally {
        setLoading(false);
      }
    }
  };

  const isLargeFile = !isFolder && (Number(target.item.size) || 0) > 200 * 1024 * 1024;
  const previewResultName = isFolder
    ? (sanitizeMovieFolder(newName) || '')
    : (buildResolvedFileName(newName) || '');

  return (
    <div className="admin-modal-overlay" onClick={onClose}>
      <div className="admin-modal-box sm" onClick={(e) => e.stopPropagation()}>
        <div className="admin-modal-header">
          <div className="admin-modal-title">
            <i className="fa-solid fa-pen" style={{ color: 'var(--admin-gold)' }}></i>
            Rename {target.type === 'folder' ? 'Folder' : 'File'}
          </div>
          <button type="button" className="admin-modal-close" onClick={onClose}>
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="admin-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div className="admin-form-group">
              <label className="admin-label">Original Name</label>
              <div style={{ fontSize: '13px', color: 'var(--admin-text-muted)', background: 'var(--admin-surface)', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--admin-border)' }}>
                <code>{target.type === 'folder' ? target.item.name : target.item.filename}</code>
              </div>
            </div>

            <div className="admin-form-group">
              <label className="admin-label">New Name</label>
              <input
                type="text"
                className="admin-input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                disabled={loading}
                autoFocus
                required
              />
              {previewResultName && previewResultName !== originalName && (
                <div style={{ fontSize: '11.5px', color: '#93c5fd', marginTop: '6px', wordBreak: 'break-all' }}>
                  Result: <code>{previewResultName}</code>
                </div>
              )}
            </div>

            {isLargeFile && (
              <div style={{ fontSize: '12px', color: '#cbd5e1', background: 'rgba(59, 130, 246, 0.1)', border: '1px solid rgba(59, 130, 246, 0.25)', padding: '8px 12px', borderRadius: '8px' }}>
                <i className="fa-solid fa-circle-info" style={{ color: '#60a5fa', marginRight: '6px' }}></i>
                Large file ({formatBytes(target.item.size)}). R2 copies chunks inside Cloudflare and updates the key automatically.
              </div>
            )}

            {error && (
              <div style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid var(--admin-danger)', color: '#fca5a5', padding: '8px 12px', borderRadius: '8px', fontSize: '13px' }}>
                <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '6px' }}></i>
                {error}
              </div>
            )}
          </div>

          <div className="admin-modal-footer">
            <button type="button" className="admin-btn text" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="admin-btn primary" disabled={loading || !newName.trim()}>
              {loading ? <i className="fa-solid fa-spinner fa-spin"></i> : 'Apply Rename'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
