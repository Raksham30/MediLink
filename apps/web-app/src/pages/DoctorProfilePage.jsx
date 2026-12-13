import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import AvatarUploader from '../components/AvatarUploader';
import ProfileCompletenessCard from '../components/ProfileCompletenessCard';
import ContactVerificationPanel from '../components/ContactVerificationPanel';
import {
  deleteMyAvatar,
  getMyDoctorProfile,
  getMyDoctorVerification,
  getMyUserProfile,
  submitDoctorVerification,
  updateMyDoctorProfile,
  uploadMyAvatar,
} from '../utils/profileApi';

const STATUS_BADGE_STYLES = {
  VERIFIED: { bg: '#ecfdf5', color: '#047857', label: 'Verified Doctor' },
  PENDING: { bg: '#eff6ff', color: '#1d4ed8', label: 'Pending Admin Review' },
  REJECTED: { bg: '#fef2f2', color: '#b91c1c', label: 'Verification Rejected' },
  REVOKED: { bg: '#fef2f2', color: '#991b1b', label: 'Verification Revoked' },
  NOT_SUBMITTED: { bg: '#f1f5f9', color: '#475569', label: 'Not Submitted' },
};

export default function DoctorProfilePage() {
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }

  const accessToken = authContext?.accessToken || null;
  const refreshAccessToken = authContext?.refreshAccessToken || null;
  const auth = { accessToken, refreshAccessToken };

  const [user, setUser] = useState(null);
  const [doctorProfile, setDoctorProfile] = useState(null);
  const [verificationData, setVerificationData] = useState(null);
  const [form, setForm] = useState({
    professionalName: '',
    specialization: '',
    qualificationsText: '',
    experienceYears: '',
    bio: '',
    languagesText: '',
    registrationNumber: '',
    medicalCouncil: '',
    registrationYear: '',
  });
  const [verifyNotes, setVerifyNotes] = useState('');
  const [verifyFiles, setVerifyFiles] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submittingVerif, setSubmittingVerif] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const syncDoctorForm = (dp) => {
    setDoctorProfile(dp);
    setForm({
      professionalName: dp.professionalName || '',
      specialization: dp.specialization || '',
      qualificationsText: (dp.qualifications || []).join(', '),
      experienceYears: dp.experienceYears ?? '',
      bio: dp.bio || '',
      languagesText: (dp.languages || []).join(', '),
      registrationNumber: dp.registrationNumber || '',
      medicalCouncil: dp.medicalCouncil || '',
      registrationYear: dp.registrationYear ?? '',
    });
    setDirty(false);
  };

  const loadAll = async () => {
    if (!accessToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [u, dp, verif] = await Promise.all([
        getMyUserProfile(auth),
        getMyDoctorProfile(auth),
        getMyDoctorVerification(auth),
      ]);
      setUser(u);
      syncDoctorForm(dp);
      setVerificationData(verif);
    } catch (err) {
      setError(err.message || 'Failed to load doctor profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [accessToken]);

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  const updateField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setDirty(true);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const updated = await updateMyDoctorProfile(
        {
          professionalName: form.professionalName,
          specialization: form.specialization,
          qualifications: form.qualificationsText,
          experienceYears: form.experienceYears === '' ? null : Number(form.experienceYears),
          bio: form.bio,
          languages: form.languagesText,
          registrationNumber: form.registrationNumber,
          medicalCouncil: form.medicalCouncil,
          registrationYear: form.registrationYear === '' ? null : Number(form.registrationYear),
        },
        auth
      );
      syncDoctorForm(updated);
      showToast('Professional profile saved.');
    } catch (err) {
      setError(err.message || 'Failed to save professional profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitVerification = async (e) => {
    e.preventDefault();
    setError('');
    setSubmittingVerif(true);
    try {
      await submitDoctorVerification(
        {
          registrationNumber: form.registrationNumber,
          medicalCouncil: form.medicalCouncil,
          qualifications: form.qualificationsText,
          notes: verifyNotes,
          files: verifyFiles,
        },
        auth
      );
      setVerifyFiles([]);
      setVerifyNotes('');
      await loadAll();
      showToast('Verification credentials submitted for Admin review.');
    } catch (err) {
      setError(err.message || 'Failed to submit verification request.');
    } finally {
      setSubmittingVerif(false);
    }
  };

  if (loading) {
    return (
      <div className="app-layout">
        {authContext ? <Navbar /> : null}
        <main className="main-content">
          <div className="card" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--slate-500)' }}>
            Loading doctor profile...
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-layout">
      {authContext ? <Navbar /> : null}
      <main className="main-content">
        <div style={{ marginBottom: '1rem' }}>
          <Link
            to="/doctor"
            className="btn btn-secondary btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', textDecoration: 'none' }}
          >
            <ArrowLeft size={16} />
            <span>Back to Doctor Dashboard</span>
          </Link>
        </div>

        <div className="page-header">
          <div>
            <h1 className="page-title">Doctor Profile</h1>
            <p className="page-subtitle">
              Manage your public profile photo, professional details, and consultation settings.
            </p>
          </div>
          {dirty && (
            <span className="badge status-pending">
              Unsaved changes
            </span>
          )}
        </div>

      {toast && (
        <div style={{ marginBottom: '16px', padding: '12px 16px', borderRadius: '12px', background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', fontWeight: 600 }}>
          {toast}
        </div>
      )}

      {error && (
        <div style={{ marginBottom: '16px', padding: '12px 16px', borderRadius: '12px', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontWeight: 500 }}>
          {error}
        </div>
      )}

      <div style={{ display: 'grid', gap: '20px' }}>
        <ProfileCompletenessCard completeness={doctorProfile?.completeness} title="Doctor Profile Completeness" />

        {/* Photo Upload */}
        <div className="card">
          <h3 style={{ margin: '0 0 14px', fontSize: '1.05rem', color: 'var(--slate-900)' }}>Public Profile Photo</h3>
          <AvatarUploader
            name={doctorProfile?.professionalName || user?.name}
            hasAvatar={Boolean(user?.hasAvatar)}
            avatarUrl={user?.avatarUrl}
            isPublicDoctor
            auth={auth}
            onUpload={async (file) => {
              const updatedUser = await uploadMyAvatar(file, auth);
              setUser(updatedUser);
              const refreshedDp = await getMyDoctorProfile(auth);
              syncDoctorForm(refreshedDp);
              showToast('Profile photo updated.');
            }}
            onDelete={async () => {
              const updatedUser = await deleteMyAvatar(auth);
              setUser(updatedUser);
              const refreshedDp = await getMyDoctorProfile(auth);
              syncDoctorForm(refreshedDp);
              showToast('Profile photo removed.');
            }}
          />
        </div>

        {/* Contact Verification (Note: never grants professional verification) */}
        <div>
          <ContactVerificationPanel
            user={user}
            auth={auth}
            onUserUpdated={(u) => setUser(u)}
            onToast={showToast}
          />
          <p style={{ margin: '8px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
            Note: Phone and email verification confirm your account contact details only; professional verification requires MediLink Admin review below.
          </p>
        </div>

        {/* Professional Profile Form */}
        <form
          onSubmit={handleSaveProfile}
          style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px' }}
        >
          <h3 style={{ margin: '0 0 16px', fontSize: '1.05rem', color: '#0f172a' }}>Professional Information</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px', marginBottom: '14px' }}>
            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Professional Name
              <input
                type="text"
                required
                value={form.professionalName}
                onChange={(e) => updateField('professionalName', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Specialization
              <input
                type="text"
                value={form.specialization}
                onChange={(e) => updateField('specialization', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Qualifications (comma-separated)
              <input
                type="text"
                value={form.qualificationsText}
                onChange={(e) => updateField('qualificationsText', e.target.value)}
                placeholder="MBBS, MD (Cardiology)"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Years of Experience
              <input
                type="number"
                min={0}
                max={80}
                value={form.experienceYears}
                onChange={(e) => updateField('experienceYears', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Languages Spoken (comma-separated)
              <input
                type="text"
                value={form.languagesText}
                onChange={(e) => updateField('languagesText', e.target.value)}
                placeholder="English, Hindi"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Medical Registration Number
              <input
                type="text"
                value={form.registrationNumber}
                onChange={(e) => updateField('registrationNumber', e.target.value)}
                placeholder="e.g. MCI-123456"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Medical Council
              <input
                type="text"
                value={form.medicalCouncil}
                onChange={(e) => updateField('medicalCouncil', e.target.value)}
                placeholder="e.g. National Medical Commission"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Registration Year
              <input
                type="number"
                min={1950}
                max={2030}
                value={form.registrationYear}
                onChange={(e) => updateField('registrationYear', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>
          </div>

          <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155', marginBottom: '16px' }}>
            Professional Bio
            <textarea
              rows={3}
              maxLength={2000}
              value={form.bio}
              onChange={(e) => updateField('bio', e.target.value)}
              placeholder="Share your clinical focus and patient care approach..."
              style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', resize: 'vertical' }}
            />
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              disabled={saving}
              style={{
                padding: '10px 20px',
                borderRadius: '10px',
                border: 'none',
                background: '#0d9488',
                color: '#fff',
                fontWeight: 700,
                cursor: saving ? 'not-allowed' : 'pointer',
              }}
            >
              {saving ? 'Saving...' : 'Save Professional Profile'}
            </button>
          </div>
        </form>
      </div>
      </main>
    </div>
  );
}
