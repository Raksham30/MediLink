import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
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
      <div style={{ maxWidth: '980px', margin: '32px auto', padding: '0 20px', color: '#64748b' }}>
        Loading doctor profile...
      </div>
    );
  }

  const verifStatus = doctorProfile?.verificationStatus || 'NOT_SUBMITTED';
  const badgeStyle = STATUS_BADGE_STYLES[verifStatus] || STATUS_BADGE_STYLES.NOT_SUBMITTED;

  return (
    <div style={{ maxWidth: '980px', margin: '0 auto', padding: '24px 20px 48px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <Link to="/doctor" style={{ color: '#0d9488', fontWeight: 600, fontSize: '0.88rem', textDecoration: 'none' }}>
            &larr; Back to Doctor Dashboard
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '6px', flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '1.6rem', color: '#0f172a' }}>Doctor Profile &amp; Credentials</h1>
            <span
              style={{
                fontSize: '0.8rem',
                fontWeight: 700,
                padding: '4px 12px',
                borderRadius: '999px',
                background: badgeStyle.bg,
                color: badgeStyle.color,
              }}
            >
              {badgeStyle.label}
            </span>
          </div>
          {verifStatus === 'VERIFIED' && (
            <p style={{ margin: '6px 0 0', fontSize: '0.85rem', color: '#047857', fontWeight: 600 }}>
              {doctorProfile?.verifiedBadgeText || 'Professional credentials reviewed by MediLink.'}
            </p>
          )}
        </div>
        {dirty && (
          <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#b45309', background: '#fef3c7', padding: '5px 12px', borderRadius: '999px' }}>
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
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '20px' }}>
          <h3 style={{ margin: '0 0 14px', fontSize: '1.05rem', color: '#0f172a' }}>Public Profile Photo</h3>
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

        {/* Credential Verification Submission */}
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '22px' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: '1.05rem', color: '#0f172a' }}>
            Professional Credential Verification
          </h3>
          {(verifStatus === 'REJECTED' || verifStatus === 'REVOKED') && doctorProfile?.lastRejectionReason && (
            <div style={{ margin: '10px 0', padding: '10px 14px', borderRadius: '10px', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '0.86rem' }}>
              <strong>Reason:</strong> {doctorProfile.lastRejectionReason}
            </div>
          )}

          <form onSubmit={handleSubmitVerification} style={{ display: 'grid', gap: '12px', marginTop: '12px' }}>
            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Upload Supporting Documents (PDF, JPEG, PNG, WebP — max 5 files, 5 MB each)
              <input
                type="file"
                multiple
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setVerifyFiles(Array.from(e.target.files || []))}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Notes for Reviewer (Optional)
              <input
                type="text"
                value={verifyNotes}
                onChange={(e) => setVerifyNotes(e.target.value)}
                placeholder="Any context about your registration or degree certificates"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="submit"
                disabled={submittingVerif || verifyFiles.length === 0}
                style={{
                  padding: '10px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0f172a',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: submittingVerif || verifyFiles.length === 0 ? 'not-allowed' : 'pointer',
                  opacity: submittingVerif || verifyFiles.length === 0 ? 0.6 : 1,
                }}
              >
                {submittingVerif ? 'Submitting...' : 'Submit for MediLink Verification'}
              </button>
            </div>
          </form>

          {verificationData?.submissions?.length > 0 && (
            <div style={{ marginTop: '18px', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
              <h4 style={{ margin: '0 0 10px', fontSize: '0.92rem', color: '#334155' }}>Submission History</h4>
              <div style={{ display: 'grid', gap: '8px' }}>
                {verificationData.submissions.map((sub) => (
                  <div
                    key={sub.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      background: '#f8fafc',
                      fontSize: '0.84rem',
                    }}
                  >
                    <div>
                      <strong>{sub.status}</strong> — {sub.documents?.length || 0} document(s)
                      {sub.decisionReason && (
                        <div style={{ color: '#64748b', marginTop: '2px' }}>Reason: {sub.decisionReason}</div>
                      )}
                    </div>
                    <span style={{ color: '#64748b' }}>
                      {sub.submittedAt ? new Date(sub.submittedAt).toLocaleDateString() : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
