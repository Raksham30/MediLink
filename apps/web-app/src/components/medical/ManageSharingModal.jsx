import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  getReportShares,
  revokeReportShare,
} from '../../utils/medicalReportsApi.js';

export const REVOCATION_NOTICE =
  'Revoking sharing stops future doctor access, but cannot recall copies already downloaded or alter finalized clinical records.';

export default function ManageSharingModal({
  isOpen = false,
  onClose,
  report = null,
  onChanged,
}) {
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }
  const { accessToken, refreshAccessToken } = authContext || {};
  const [shares, setShares] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [revokingId, setRevokingId] = useState(null);

  const loadShares = useCallback(async () => {
    if (!isOpen || !report?.id || !accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getReportShares(report.id, {
        accessToken,
        refreshAccessToken,
      });
      setShares(data?.shares || []);
    } catch (err) {
      setError(err?.message || 'Unable to load sharing details.');
    } finally {
      setLoading(false);
    }
  }, [isOpen, report?.id, accessToken, refreshAccessToken]);

  useEffect(() => {
    loadShares();
  }, [loadShares]);

  if (!isOpen || !report) return null;

  const handleRevoke = async (shareId) => {
    if (revokingId) return;
    setRevokingId(shareId);
    setError(null);
    try {
      await revokeReportShare(shareId, { accessToken, refreshAccessToken });
      await loadShares();
      onChanged?.();
    } catch (err) {
      setError(err?.message || 'Failed to revoke sharing.');
    } finally {
      setRevokingId(null);
    }
  };

  const modalNode = (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manage-sharing-title"
      onClick={() => onClose?.()}
    >
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '580px' }}
      >
        <div className="modal-header">
          <div>
            <h3 id="manage-sharing-title" className="modal-title">
              Manage Sharing — {report.title}
            </h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--slate-500)', margin: 0 }}>
              {report.category}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onClose?.()}
            aria-label="Close"
            style={{ border: 'none', background: 'transparent' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div
            className="alert alert-warning"
            style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.82rem' }}
          >
            <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{REVOCATION_NOTICE}</span>
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          {loading ? (
            <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--slate-500)' }}>
              Loading sharing history...
            </div>
          ) : shares.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--slate-500)' }}>
              This report has not been shared with any appointments.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {shares.map((share) => (
                <div
                  key={share.id}
                  style={{
                    border: '1px solid var(--slate-200)',
                    borderRadius: 'var(--radius-md)',
                    padding: '0.75rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ fontSize: '0.82rem' }}>
                    <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                      Appointment: <span className="code-chip">{share.appointmentId}</span>
                    </div>
                    <div style={{ color: 'var(--slate-600)', marginTop: '0.2rem' }}>
                      Doctor: <span className="code-chip">{share.doctorId}</span> • Hospital:{' '}
                      <span className="code-chip">{share.hospitalId}</span>
                    </div>
                    <div style={{ color: 'var(--slate-500)', marginTop: '0.2rem' }}>
                      Status: <strong>{share.status}</strong>
                      {share.expiresAt
                        ? ` • Expires ${new Date(share.expiresAt).toLocaleDateString()}`
                        : ''}
                    </div>
                  </div>

                  {(share.status === 'ACTIVE' || share.status === 'PENDING') && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={revokingId === share.id}
                      onClick={() => handleRevoke(share.id)}
                    >
                      {revokingId === share.id ? 'Revoking...' : 'Revoke'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={() => onClose?.()}>
            Close
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
