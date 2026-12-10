import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Archive,
  ArrowLeft,
  Calendar,
  Edit3,
  Phone,
  Plus,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { authFetch } from '../utils/api.js';
import Navbar from '../components/Navbar.jsx';
import FamilyMemberModal from '../components/FamilyMemberModal.jsx';
import {
  archiveFamilyMember,
  calculateAge,
  createFamilyMember,
  getMemberInitials,
  listFamilyMembers,
  updateFamilyMember,
} from '../utils/familyMembersApi.js';

const APPOINTMENT_API_URL =
  import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

export default function FamilyMembersPage() {
  const { user, accessToken, refreshAccessToken } = useAuth();
  const navigate = useNavigate();

  const [members, setMembers] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ACTIVE'); // 'ACTIVE' | 'ARCHIVED' | 'ALL'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState(null);

  const [archivingMember, setArchivingMember] = useState(null);
  const [archivingBusy, setArchivingBusy] = useState(false);

  const loadData = useCallback(async () => {
    if (!user?.id || !accessToken) return;
    try {
      setLoading(true);
      setError(null);

      const [membersRes, apptsRes] = await Promise.all([
        listFamilyMembers(
          { status: statusFilter },
          { accessToken, refreshAccessToken }
        ),
        authFetch(
          `${APPOINTMENT_API_URL}/api/appointments/patient/${user.id}`,
          {},
          { accessToken, refreshAccessToken }
        )
          .then((r) => (r.ok ? r.json() : { data: [] }))
          .catch(() => ({ data: [] })),
      ]);

      setMembers(membersRes?.familyMembers || []);
      setAppointments(apptsRes?.data || []);
    } catch (err) {
      setError(err?.message || 'Unable to load Friends & Family profiles.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, accessToken, refreshAccessToken, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const statsByDependentId = {};
  for (const appt of appointments) {
    if (!appt?.dependentId) continue;
    const key = String(appt.dependentId);
    if (!statsByDependentId[key]) {
      statsByDependentId[key] = { count: 0, lastConsultationDate: null };
    }
    statsByDependentId[key].count += 1;
    if (appt.status === 'completed') {
      const dt = new Date(appt.completedAt || appt.date);
      if (
        !Number.isNaN(dt.getTime()) &&
        (!statsByDependentId[key].lastConsultationDate ||
          dt > statsByDependentId[key].lastConsultationDate)
      ) {
        statsByDependentId[key].lastConsultationDate = dt;
      }
    }
  }

  const handleSaveMember = async (payload) => {
    setSaving(true);
    setModalError(null);
    try {
      if (editingMember) {
        await updateFamilyMember(
          editingMember.id,
          payload,
          { accessToken, refreshAccessToken }
        );
        setToast(`${payload.fullName}'s profile updated.`);
      } else {
        await createFamilyMember(payload, { accessToken, refreshAccessToken });
        setToast(`${payload.fullName} added to Friends & Family.`);
      }
      setModalOpen(false);
      setEditingMember(null);
      await loadData();
    } catch (err) {
      setModalError(err?.message || 'Failed to save family member.');
      throw err;
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archivingMember || archivingBusy) return;
    setArchivingBusy(true);
    setError(null);
    try {
      await archiveFamilyMember(archivingMember.id, {
        accessToken,
        refreshAccessToken,
      });
      setToast(`${archivingMember.fullName} archived. Historical appointments remain preserved.`);
      setArchivingMember(null);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to archive family member.');
    } finally {
      setArchivingBusy(false);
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
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
              textDecoration: 'none',
            }}
          >
            <ArrowLeft size={16} />
            <span>Back to Patient Dashboard</span>
          </Link>
        </div>

        <div className="page-header">
          <div>
            <h1 className="page-title">Friends &amp; Family</h1>
            <p className="page-subtitle">
              Manage saved dependent profiles to book appointments on their behalf.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingMember(null);
              setModalError(null);
              setModalOpen(true);
            }}
          >
            <Plus size={18} />
            <span>Add Family Member</span>
          </button>
        </div>

        {toast && (
          <div className="alert alert-success" style={{ marginBottom: '1rem' }} role="status">
            <span>{toast}</span>
          </div>
        )}

        {error && (
          <div className="alert alert-error" style={{ marginBottom: '1rem' }} role="alert">
            <span>{error}</span>
          </div>
        )}

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
          {[
            { key: 'ACTIVE', label: 'Active' },
            { key: 'ARCHIVED', label: 'Archived' },
            { key: 'ALL', label: 'All' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`btn btn-sm ${statusFilter === tab.key ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="card" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--slate-500)' }}>
            Loading Friends &amp; Family profiles...
          </div>
        ) : members.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: '2.5rem' }}>
            <div
              className="stat-icon-wrapper"
              style={{ width: '52px', height: '52px', margin: '0 auto 0.75rem' }}
            >
              <Users size={24} />
            </div>
            <h3 style={{ color: 'var(--slate-900)', marginBottom: '0.35rem' }}>
              No {statusFilter === 'ARCHIVED' ? 'archived' : 'saved'} family members
            </h3>
            <p style={{ color: 'var(--slate-500)', marginBottom: '1rem' }}>
              Add a family member or friend to book consultations on their behalf without creating a separate account.
            </p>
            {statusFilter !== 'ARCHIVED' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setEditingMember(null);
                  setModalError(null);
                  setModalOpen(true);
                }}
              >
                <Plus size={16} />
                <span>Add Family Member</span>
              </button>
            )}
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
              gap: '1rem',
            }}
          >
            {members.map((member) => {
              const age = calculateAge(member.dateOfBirth);
              const stats = statsByDependentId[member.id] || {
                count: 0,
                lastConsultationDate: null,
              };
              const isArchived = member.status === 'ARCHIVED';

              return (
                <div key={member.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div
                      style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: '50%',
                        background: 'var(--primary-100)',
                        color: 'var(--primary-800)',
                        display: 'grid',
                        placeItems: 'center',
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {getMemberInitials(member.fullName)}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 700, color: 'var(--slate-900)', fontSize: '1.05rem' }}>
                        {member.fullName}
                      </div>
                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                        <span className="badge department">{member.relationship}</span>
                        {isArchived && <span className="badge status-cancelled">ARCHIVED</span>}
                      </div>
                    </div>
                  </div>

                  <div style={{ fontSize: '0.85rem', color: 'var(--slate-600)', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Phone size={14} />
                      <span>{member.phoneNumber}</span>
                    </div>
                    <div>
                      <strong>Age:</strong> {age !== null ? `${age} yrs` : 'Not specified'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Calendar size={14} />
                      <span>
                        {stats.count} {stats.count === 1 ? 'appointment' : 'appointments'}
                        {stats.lastConsultationDate
                          ? ` • Last visit ${stats.lastConsultationDate.toLocaleDateString()}`
                          : ''}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: 'auto' }}>
                    {!isArchived && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() =>
                          navigate('/patient', {
                            state: { preselectedDependent: member },
                          })
                        }
                      >
                        Book Appointment
                      </button>
                    )}
                    <Link
                      to={`/patient/medical-records/family/${encodeURIComponent(member.id)}`}
                      className="btn btn-outline-primary btn-sm"
                      style={{ textDecoration: 'none' }}
                    >
                      View Records
                    </Link>
                    <Link
                      to={`/patient/medical-records/reports?dependentId=${encodeURIComponent(member.id)}`}
                      className="btn btn-outline-primary btn-sm"
                      style={{ textDecoration: 'none' }}
                    >
                      Manage Medical Reports
                    </Link>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setEditingMember(member);
                        setModalError(null);
                        setModalOpen(true);
                      }}
                    >
                      <Edit3 size={14} />
                      <span>Edit</span>
                    </button>
                    {!isArchived && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setArchivingMember(member)}
                      >
                        <Archive size={14} />
                        <span>Archive</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <FamilyMemberModal
        isOpen={modalOpen}
        onClose={() => {
          if (!saving) {
            setModalOpen(false);
            setEditingMember(null);
          }
        }}
        onSave={handleSaveMember}
        initialMember={editingMember}
        isSaving={saving}
        error={modalError}
      />

      {archivingMember && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="archive-member-title"
        >
          <div className="modal-card" style={{ maxWidth: '440px' }}>
            <div className="modal-header">
              <h3 id="archive-member-title" className="modal-title">
                Archive Family Member?
              </h3>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--slate-700)', lineHeight: 1.5 }}>
                Archive <strong>{archivingMember.fullName}</strong>? They will no longer appear in
                new booking selections, but all historical appointments and records will be preserved.
              </p>
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={archivingBusy}
                onClick={() => setArchivingMember(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={archivingBusy}
                onClick={handleConfirmArchive}
              >
                {archivingBusy ? 'Archiving...' : 'Archive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
