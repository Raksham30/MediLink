import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, EyeOff, RefreshCw, RotateCcw, ShieldAlert, XCircle } from 'lucide-react';
import {
  adminDismissReviewReport,
  adminHideReview,
  adminRestoreReview,
  getAdminReviewReports,
} from '../../utils/reviewsApi.js';

const STATUS_TABS = ['OPEN', 'ACTIONED', 'DISMISSED', 'ALL'];

export default function AdminReviewModeration({ auth }) {
  const [statusFilter, setStatusFilter] = useState('OPEN');
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [reasonDrafts, setReasonDrafts] = useState({});

  const loadReports = useCallback(async () => {
    if (!auth?.accessToken) return;
    try {
      setLoading(true);
      setError(null);
      const data = await getAdminReviewReports({ status: statusFilter, page: 1, limit: 20 }, auth);
      setReports(data?.reports || []);
    } catch (err) {
      setError(err?.message || 'Unable to load reported reviews.');
    } finally {
      setLoading(false);
    }
  }, [auth?.accessToken, statusFilter]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleHide = async (report) => {
    const reason = (reasonDrafts[report.id] || '').trim() || `Moderation action for ${report.reason}`;
    setBusyId(report.id);
    setError(null);
    setActionSuccess(null);
    try {
      await adminHideReview(report.reviewId, reason, auth);
      setActionSuccess(`Review ${report.reviewId} hidden.`);
      await loadReports();
    } catch (err) {
      setError(err?.message || 'Failed to hide review.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (report) => {
    const reason = (reasonDrafts[report.id] || '').trim() || 'Restored after admin review';
    setBusyId(report.id);
    setError(null);
    setActionSuccess(null);
    try {
      await adminRestoreReview(report.reviewId, reason, auth);
      setActionSuccess(`Review ${report.reviewId} restored.`);
      await loadReports();
    } catch (err) {
      setError(err?.message || 'Failed to restore review.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (report) => {
    const reason = (reasonDrafts[report.id] || '').trim() || 'Dismissed by admin';
    setBusyId(report.id);
    setError(null);
    setActionSuccess(null);
    try {
      await adminDismissReviewReport(report.id, reason, auth);
      setActionSuccess('Report dismissed without hiding the review.');
      await loadReports();
    } catch (err) {
      setError(err?.message || 'Failed to dismiss report.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      className="card"
      style={{ marginTop: '1.75rem' }}
      aria-label="Review Moderation"
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div
            className="stat-icon-wrapper"
            style={{ backgroundColor: '#fef3c7', color: '#b45309', width: '40px', height: '40px' }}
          >
            <ShieldAlert size={20} />
          </div>
          <div>
            <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0 }}>
              Review Moderation Reports
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--slate-500)', margin: 0 }}>
              Inspect flagged reviews, hide policy violations, restore reviews, or dismiss reports.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {STATUS_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              className={`btn btn-sm ${statusFilter === tab ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter(tab)}
            >
              {tab}
            </button>
          ))}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={loadReports}
            disabled={loading}
            aria-label="Refresh review reports"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" style={{ marginBottom: '0.9rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {actionSuccess && (
        <div className="alert alert-success" style={{ marginBottom: '0.9rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <CheckCircle2 size={16} />
          <span>{actionSuccess}</span>
        </div>
      )}

      {loading ? (
        <p style={{ color: 'var(--slate-500)', margin: 0 }}>Loading review moderation reports...</p>
      ) : reports.length === 0 ? (
        <p style={{ color: 'var(--slate-500)', margin: 0 }}>
          No {statusFilter.toLowerCase()} review reports found.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {reports.map((report) => (
            <div
              key={report.id}
              style={{
                border: '1px solid var(--slate-200)',
                borderRadius: '12px',
                padding: '0.9rem',
                background: '#f8fafc',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
                <div>
                  <strong>Reason:</strong> {report.reason}{' '}
                  <span style={{ color: 'var(--slate-500)', fontSize: '0.82rem' }}>
                    • Reporter: {report.reporterRole} • Review ID: {report.reviewId}
                  </span>
                </div>
                <span className="badge">{report.status}</span>
              </div>

              {report.note && (
                <p style={{ margin: '0 0 0.6rem', fontSize: '0.88rem', color: 'var(--slate-700)' }}>
                  Note: {report.note}
                </p>
              )}

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ flex: 1, minWidth: '200px', padding: '0.4rem 0.65rem', fontSize: '0.85rem' }}
                  placeholder="Moderation reason / audit note..."
                  value={reasonDrafts[report.id] || ''}
                  onChange={(e) =>
                    setReasonDrafts((prev) => ({ ...prev, [report.id]: e.target.value }))
                  }
                />
                {report.status === 'OPEN' && (
                  <>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busyId === report.id}
                      onClick={() => handleHide(report)}
                    >
                      <EyeOff size={14} />
                      <span>Hide Review</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busyId === report.id}
                      onClick={() => handleDismiss(report)}
                    >
                      <XCircle size={14} />
                      <span>Dismiss</span>
                    </button>
                  </>
                )}
                {report.status === 'ACTIONED' && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyId === report.id}
                    onClick={() => handleRestore(report)}
                  >
                    <RotateCcw size={14} />
                    <span>Restore Review</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
