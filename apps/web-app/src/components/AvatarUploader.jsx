import React, { useEffect, useState } from 'react';
import { fetchMyAvatarBlobUrl, resolvePublicAvatarUrl } from '../utils/profileApi';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE_BYTES = 5 * 1024 * 1024;

export default function AvatarUploader({
  name = 'User',
  hasAvatar = false,
  avatarUrl = '',
  isPublicDoctor = false,
  auth,
  onUpload,
  onDelete,
}) {
  const [previewUrl, setPreviewUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';

    async function loadAvatar() {
      if (!hasAvatar && !avatarUrl) {
        setPreviewUrl('');
        return;
      }
      if (isPublicDoctor && avatarUrl) {
        setPreviewUrl(resolvePublicAvatarUrl(avatarUrl));
        return;
      }
      if (auth?.accessToken && hasAvatar) {
        try {
          objectUrl = await fetchMyAvatarBlobUrl(auth);
          if (active && objectUrl) {
            setPreviewUrl(objectUrl);
          }
        } catch {
          if (active) setPreviewUrl('');
        }
      }
    }

    loadAvatar();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [hasAvatar, avatarUrl, isPublicDoctor, auth?.accessToken]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError('');
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Only JPEG, PNG, and WebP images are supported (SVG is not allowed).');
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setError('Image must be 5 MB or smaller.');
      return;
    }

    setUploading(true);
    try {
      await onUpload(file);
    } catch (err) {
      setError(err.message || 'Failed to upload photo.');
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmDelete = async () => {
    setError('');
    setUploading(true);
    try {
      await onDelete();
      setConfirmRemove(false);
      setPreviewUrl('');
    } catch (err) {
      setError(err.message || 'Failed to remove photo.');
    } finally {
      setUploading(false);
    }
  };

  const initials = String(name || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap' }}>
      <div
        style={{
          width: '88px',
          height: '88px',
          borderRadius: '50%',
          overflow: 'hidden',
          background: '#ccfbf1',
          color: '#0f766e',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontWeight: 700,
          fontSize: '1.5rem',
          border: '2px solid #99f6e4',
          flexShrink: 0,
        }}
      >
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={`${name} avatar`}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <span>{initials || 'U'}</span>
        )}
      </div>

      <div style={{ flex: 1, minWidth: '220px' }}>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <label
            style={{
              display: 'inline-block',
              padding: '8px 14px',
              borderRadius: '10px',
              background: '#0d9488',
              color: '#ffffff',
              fontSize: '0.86rem',
              fontWeight: 600,
              cursor: uploading ? 'not-allowed' : 'pointer',
              opacity: uploading ? 0.6 : 1,
            }}
          >
            {uploading ? 'Processing...' : hasAvatar ? 'Change Photo' : 'Upload Photo'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              disabled={uploading}
              style={{ display: 'none' }}
            />
          </label>

          {hasAvatar && !confirmRemove && (
            <button
              type="button"
              disabled={uploading}
              onClick={() => setConfirmRemove(true)}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: '1px solid #fecaca',
                background: '#fef2f2',
                color: '#b91c1c',
                fontSize: '0.86rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Remove Photo
            </button>
          )}

          {confirmRemove && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span style={{ fontSize: '0.82rem', color: '#b91c1c', fontWeight: 600 }}>Remove photo?</span>
              <button
                type="button"
                disabled={uploading}
                onClick={handleConfirmDelete}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#dc2626',
                  color: '#fff',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Confirm
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => setConfirmRemove(false)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#334155',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
          JPEG, PNG, or WebP up to 5 MB. Automatically cropped to 512×512 with EXIF metadata stripped.
        </p>
        {error && (
          <p style={{ margin: '6px 0 0', fontSize: '0.82rem', color: '#dc2626', fontWeight: 500 }}>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
