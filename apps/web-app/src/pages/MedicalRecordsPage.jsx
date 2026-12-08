import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, FileText, Stethoscope, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import Navbar from '../components/Navbar.jsx';
import {
  fetchPrescriptionPdfUrl,
  getMyConsultations,
} from '../utils/consultationsApi.js';
import { listFamilyMembers } from '../utils/familyMembersApi.js';

export default function MedicalRecordsPage() {
  const { accessToken, refreshAccessToken } = useAuth();
  const [consultations, setConsultations] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [familyMembers, setFamilyMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    setLoading(true);
    Promise.all([
      getMyConsultations({ accessToken, refreshAccessToken }),
      listFamilyMembers({ status: 'ALL' }, { accessToken, refreshAccessToken }).catch(
        () => ({ familyMembers: [] })
      ),
    ])
      .then(([consultRes, famRes]) => {
        if (!active) return;
        setConsultations(consultRes?.consultations || []);
        setReminders(consultRes?.followUpReminders || []);
        setFamilyMembers(famRes?.familyMembers || []);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Unable to load medical records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accessToken]);

  const handleOpenPrescription = async (consultationId) => {
    try {
      const url = await fetchPrescriptionPdfUrl(consultationId, {
        accessToken,
        refreshAccessToken,
      });
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err?.message || 'Unable to open prescription PDF.');
    }
  };

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div style={{ marginBottom: '1rem' }}>
          <Link
            to="/patient"
            className="btn btn-secondary btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', textDecoration: 'none' }}
          >
            <ArrowLeft size={16} />
            <span>Back to Patient Dashboard</span>
          </Link>
        </div>

        <div className="page-header">
          <div>
            <h1 className="page-title">My Medical Records</h1>
            <p className="page-subtitle">
              Your personal consultation history, private PDF reports, and Friends &amp; Family records.
            </p>
          </div>
        </div>

        {error && (
          <div className="alert alert-error" style={{ marginBottom: '1rem' }} role="alert">
            {error}
          </div>
        )}

        {/* Section 1: My Consultation History (SELF only) */}
        <section className="card" style={{ marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
            <Stethoscope size={19} style={{ color: 'var(--primary-600)' }} />
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>
              1. My Consultation History (Self Only)
            </h2>
          </div>

          {loading ? (
            <div style={{ color: 'var(--slate-500)', padding: '1rem 0' }}>Loading consultation history...</div>
          ) : consultations.length === 0 ? (
            <div style={{ color: 'var(--slate-500)', fontSize: '0.9rem' }}>
              No finalized consultations for your account yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {consultations.map((c) => (
                <div
                  key={c.id}
                  style={{
                    border: '1px solid var(--slate-200)',
                    borderRadius: 'var(--radius-md)',
                    padding: '0.85rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                        {c.doctorSnapshot?.name || 'Doctor'} — {c.hospitalSnapshot?.name || 'Hospital'}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)' }}>
                        Finalized: {c.finalizedAt ? new Date(c.finalizedAt).toLocaleString() : '—'} • v{c.version}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline-primary btn-sm"
                      onClick={() => handleOpenPrescription(c.id)}
                    >
                      <Download size={14} />
                      <span>Prescription PDF</span>
                    </button>
                  </div>
                  {c.assessment && (
                    <p style={{ margin: '0.45rem 0 0', fontSize: '0.875rem', color: 'var(--slate-700)' }}>
                      <strong>Assessment:</strong> {c.assessment}
                    </p>
                  )}
                  {c.additionalRemarks && (
                    <p style={{ margin: '0.25rem 0 0', fontSize: '0.875rem', color: 'var(--slate-700)' }}>
                      <strong>Remarks:</strong> {c.additionalRemarks}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {reminders.length > 0 && (
            <div style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--slate-200)' }}>
              <strong style={{ fontSize: '0.875rem', color: 'var(--primary-800)' }}>
                Upcoming Follow-Ups ({reminders.length})
              </strong>
              {reminders.map((rem) => (
                <div key={rem._id} style={{ fontSize: '0.85rem', color: 'var(--slate-700)', marginTop: '0.35rem' }}>
                  {rem.doctorName} • Recommended: {new Date(rem.recommendedDate).toLocaleDateString()}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 2: Medical Reports */}
        <section className="card" style={{ marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <FileText size={19} style={{ color: 'var(--primary-600)' }} />
              <div>
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>
                  2. Medical Reports
                </h2>
                <p style={{ fontSize: '0.82rem', color: 'var(--slate-500)', margin: 0 }}>
                  Upload, preview, download, and manage sharing for your PDF medical reports.
                </p>
              </div>
            </div>
            <Link
              to="/patient/medical-records/reports"
              className="btn btn-primary btn-sm"
              style={{ textDecoration: 'none' }}
            >
              Open Medical Reports
            </Link>
          </div>
        </section>

        {/* Section 3: Friends & Family Records */}
        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
            <Users size={19} style={{ color: 'var(--primary-600)' }} />
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>
              3. Friends &amp; Family Records
            </h2>
          </div>

          {familyMembers.length === 0 ? (
            <div style={{ fontSize: '0.9rem', color: 'var(--slate-500)' }}>
              No saved Friends &amp; Family profiles yet.{' '}
              <Link to="/patient/family-members" className="review-link">
                Manage Friends &amp; Family
              </Link>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '0.75rem' }}>
              {familyMembers.map((m) => (
                <div
                  key={m.id}
                  style={{
                    border: '1px solid var(--slate-200)',
                    borderRadius: 'var(--radius-md)',
                    padding: '0.85rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem',
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>{m.fullName}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)' }}>
                    {m.relationship} • {m.status}
                  </div>
                  <Link
                    to={`/patient/medical-records/family/${encodeURIComponent(m.id)}`}
                    className="btn btn-outline-primary btn-sm"
                    style={{ textDecoration: 'none', alignSelf: 'flex-start' }}
                  >
                    View Records
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
