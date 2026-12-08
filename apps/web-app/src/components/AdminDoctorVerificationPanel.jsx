import React, { useEffect, useState } from 'react';
import {
  approveDoctorVerification,
  fetchAdminVerificationDocBlobUrl,
  listAdminDoctorVerifications,
  rejectDoctorVerification,
  revokeDoctorVerification,
} from '../utils/profileApi';

export default function AdminDoctorVerificationPanel({ auth }) {
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionBusyId, setActionBusyId] = useState('');
  const [reasonById, setReasonById] = useState({});
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const loadQueue = async (status = statusFilter) => {
    if (!auth?.accessToken) return;
    setLoading(true);
    setError('');
    try {
      const data = await listAdminDoctorVerifications({ status }, auth);
      setItems(data.verifications || []);
    } catch (err) {
      setError(err.message || 'Failed to load doctor verification queue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQueue(statusFilter);
  }, [statusFilter, auth?.accessToken]);

  const handleViewDoc = async (verifId, docId) => {
    try {
      const url = await fetchAdminVerificationDocBlobUrl(verifId, docId, auth);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err.message || 'Could not open verification document.');
    }
  };

  const handleApprove = async (id) => {
    setActionBusyId(id);
    setError('');
    try {
      await approveDoctorVerification(id, reasonById[id] || '', auth);
      showToast('Doctor credentials approved.');
      await loadQueue(statusFilter);
    } catch (err) {
      setError(err.message || 'Approval failed.');
    } finally {
      setActionBusyId('');
    }
  };

  const handleRejectOrRevoke = async (id, mode) => {
    const reason = (reasonById[id] || '').trim();
    if (!reason) {
      setError(`Please enter a reason before ${mode === 'reject' ? 'rejecting' : 'revoking'}.`);
      return;
    }
    setActionBusyId(id);
    setError('');
    try {
      if (mode === 'reject') {
        await rejectDoctorVerification(id, reason, auth);
        showToast('Verification rejected.');
      } else {
        await revokeDoctorVerification(id, reason, auth);
        showToast('Verification revoked.');
      }
      await loadQueue(statusFilter);
    } catch (err) {
      setError(err.message || 'Action failed.');
    } finally {
      setActionBusyId('');
    }
  };

  return (
    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px', marginTop: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.15rem', color: '#0f172a' }}>Doctor Credential Verifications</h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Review submitted medical registrations and supporting documents.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {['PENDING', 'VERIFIED', 'REJECTED', 'REVOKED', 'ALL'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              style={{
                padding: '6px 12px',
                borderRadius: '999px',
                border: '1px solid #cbd5e1',
                background: statusFilter === st ? '#0d9488' : '#ffffff',
                color: statusFilter === st ? '#ffffff' : '#334155',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {toast && (
        <div style={{ marginBottom: '12px', padding: '10px 14px', borderRadius: '10px', background: '#ecfdf5', color: '#047857', fontWeight: 600 }}>
          {toast}
        </div>
      )}
      {error && (
        <div style={{ marginBottom: '12px', padding: '10px 14px', borderRadius: '10px', background: '#fef2f2', color: '#b91c1c' }}>
          {error}
        </div>
      )}

      {loading ? (
        <p style={{ color: '#64748b', margin: 0 }}>Loading verification submissions...</p>
      ) : items.length === 0 ? (
        <p style={{ color: '#64748b', margin: 0 }}>No {statusFilter.toLowerCase()} verification submissions found.</p>
      ) : (
        <div style={{ display: 'grid', gap: '14px' }}>
          {items.map((item) => {
            const snap = item.submittedSnapshot || {};
            const busy = actionBusyId === item.id;
            return (
              <div
                key={item.id}
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '16px',
                  background: '#f8fafc',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>
                      {snap.professionalName || item.doctorProfile?.professionalName || 'Doctor'} — {snap.specialization || 'General'}
                    </div>
                    <div style={{ fontSize: '0.84rem', color: '#475569', marginTop: '4px' }}>
                      Reg: <strong>{snap.registrationNumber || '—'}</strong> ({snap.medicalCouncil || '—'})
                      {snap.qualifications?.length ? ` · ${snap.qualifications.join(', ')}` : ''}
                    </div>
                  </div>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, padding: '4px 10px', borderRadius: '999px', background: '#e2e8f0', color: '#0f172a' }}>
                    {item.status}
                  </span>
                </div>

                {item.documents?.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
                    {item.documents.map((doc) => (
                      <button
                        key={doc.docId}
                        type="button"
                        onClick={() => handleViewDoc(item.id, doc.docId)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: '1px solid #99f6e4',
                          background: '#f0fdfa',
                          color: '#0f766e',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        View: {doc.originalFilename}
                      </button>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px', alignItems: 'center' }}>
                  <input
                    type="text"
                    value={reasonById[item.id] || ''}
                    onChange={(e) => setReasonById((prev) => ({ ...prev, [item.id]: e.target.value }))}
                    placeholder="Reason / note (required for reject or revoke)"
                    style={{ flex: 1, minWidth: '220px', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                  />
                  {item.status !== 'VERIFIED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleApprove(item.id)}
                      style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#059669', color: '#fff', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer' }}
                    >
                      Approve
                    </button>
                  )}
                  {item.status === 'PENDING' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRejectOrRevoke(item.id, 'reject')}
                      style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#dc2626', color: '#fff', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer' }}
                    >
                      Reject
                    </button>
                  )}
                  {item.status === 'VERIFIED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRejectOrRevoke(item.id, 'revoke')}
                      style={{ padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#b91c1c', color: '#fff', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer' }}
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
