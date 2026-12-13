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
  getMyUserProfile,
  updateMyUserProfile,
  uploadMyAvatar,
} from '../utils/profileApi';

export default function PatientProfilePage() {
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }

  const accessToken = authContext?.accessToken || null;
  const refreshAccessToken = authContext?.refreshAccessToken || null;
  const auth = { accessToken, refreshAccessToken };

  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({
    name: '',
    publicDisplayName: '',
    email: '',
    phoneNumber: '',
    dateOfBirth: '',
    gender: '',
    timezone: 'Asia/Kolkata',
    bloodGroup: '',
    allergiesText: '',
    conditionsText: '',
    emergencyName: '',
    emergencyPhone: '',
  });
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const syncFormFromUser = (u) => {
    setProfile(u);
    setForm({
      name: u.name || '',
      publicDisplayName: u.publicDisplayName || '',
      email: u.email || '',
      phoneNumber: u.phoneNumber || '',
      dateOfBirth: u.dateOfBirth ? String(u.dateOfBirth).slice(0, 10) : '',
      gender: u.gender || '',
      timezone: u.timezone || 'Asia/Kolkata',
      bloodGroup: u.medicalProfile?.bloodGroup || '',
      allergiesText: (u.medicalProfile?.allergies || []).join(', '),
      conditionsText: (u.medicalProfile?.conditions || []).join(', '),
      emergencyName: u.medicalProfile?.emergencyContact?.name || '',
      emergencyPhone: u.medicalProfile?.emergencyContact?.phoneNumber || '',
    });
    setDirty(false);
  };

  useEffect(() => {
    let active = true;
    async function load() {
      if (!accessToken) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const u = await getMyUserProfile(auth);
        if (active) syncFormFromUser(u);
      } catch (err) {
        if (active) setError(err.message || 'Failed to load profile.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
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

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const updated = await updateMyUserProfile(
        {
          name: form.name,
          publicDisplayName: form.publicDisplayName,
          email: form.email,
          phoneNumber: form.phoneNumber || null,
          dateOfBirth: form.dateOfBirth || null,
          gender: form.gender || null,
          timezone: form.timezone,
          medicalProfile: {
            bloodGroup: form.bloodGroup || null,
            allergies: form.allergiesText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            conditions: form.conditionsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            emergencyContact: {
              name: form.emergencyName,
              phoneNumber: form.emergencyPhone,
            },
          },
        },
        auth
      );
      syncFormFromUser(updated);
      showToast('Profile saved successfully.');
    } catch (err) {
      setError(err.message || 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="app-layout">
        {authContext ? <Navbar /> : null}
        <main className="main-content">
          <div className="card" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--slate-500)' }}>
            Loading your profile...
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
            <h1 className="page-title">My Profile &amp; Verification</h1>
            <p className="page-subtitle">
              Manage your personal details, avatar, contact verification, and emergency medical profile.
            </p>
          </div>
          {dirty && (
            <span className="badge status-pending">
              Unsaved changes
            </span>
          )}
        </div>

        {toast && (
          <div className="alert alert-success" role="status">
            {toast}
          </div>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <div style={{ display: 'grid', gap: '1.25rem' }}>
          <ProfileCompletenessCard completeness={profile?.completeness} />

          {/* Avatar Section */}
          <div className="card">
            <h2 style={{ margin: '0 0 0.875rem', fontSize: '1.05rem', fontWeight: 700, color: 'var(--slate-900)' }}>
              Profile Photo
            </h2>
            <AvatarUploader
              name={profile?.name}
              hasAvatar={Boolean(profile?.hasAvatar)}
              avatarUrl={profile?.avatarUrl}
              auth={auth}
              onUpload={async (file) => {
                const updated = await uploadMyAvatar(file, auth);
                setProfile(updated);
                showToast('Profile photo updated.');
              }}
              onDelete={async () => {
                const updated = await deleteMyAvatar(auth);
                setProfile(updated);
                showToast('Profile photo removed.');
              }}
            />
          </div>

          {/* Contact Verification */}
          <ContactVerificationPanel
            user={profile}
            auth={auth}
            onUserUpdated={(updated) => syncFormFromUser(updated)}
            onToast={showToast}
          />

          {/* Personal & Medical Profile Form */}
          <form onSubmit={handleSave} className="card">
            <h2 style={{ margin: '0 0 1rem', fontSize: '1.05rem', fontWeight: 700, color: 'var(--slate-900)' }}>
              Personal Details
            </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px', marginBottom: '20px' }}>
            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Full Name
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => updateField('name', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Public Reviewer Display Name (Optional)
              <input
                type="text"
                value={form.publicDisplayName}
                onChange={(e) => updateField('publicDisplayName', e.target.value)}
                placeholder="Shown on public reviews"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Email Address
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Phone Number (E.164)
              <input
                type="tel"
                value={form.phoneNumber}
                onChange={(e) => updateField('phoneNumber', e.target.value)}
                placeholder="+919876543210"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Date of Birth
              <input
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => updateField('dateOfBirth', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Gender
              <select
                value={form.gender}
                onChange={(e) => updateField('gender', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#fff' }}
              >
                <option value="">Select gender</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </label>
          </div>

          <h3 style={{ margin: '10px 0 12px', fontSize: '1.05rem', color: '#0f172a' }}>
            Private Medical &amp; Emergency Info
          </h3>
          <p style={{ margin: '0 0 14px', fontSize: '0.82rem', color: '#64748b' }}>
            Optional and kept strictly private to your account.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px', marginBottom: '20px' }}>
            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Blood Group
              <select
                value={form.bloodGroup}
                onChange={(e) => updateField('bloodGroup', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#fff' }}
              >
                <option value="">Select blood group</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                  <option key={bg} value={bg}>{bg}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Allergies (comma-separated)
              <input
                type="text"
                value={form.allergiesText}
                onChange={(e) => updateField('allergiesText', e.target.value)}
                placeholder="e.g. Penicillin, Peanuts"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Chronic Conditions (comma-separated)
              <input
                type="text"
                value={form.conditionsText}
                onChange={(e) => updateField('conditionsText', e.target.value)}
                placeholder="e.g. Asthma, Hypertension"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Emergency Contact Name
              <input
                type="text"
                value={form.emergencyName}
                onChange={(e) => updateField('emergencyName', e.target.value)}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>

            <label style={{ display: 'grid', gap: '6px', fontSize: '0.86rem', fontWeight: 600, color: '#334155' }}>
              Emergency Contact Phone (E.164)
              <input
                type="tel"
                value={form.emergencyPhone}
                onChange={(e) => updateField('emergencyPhone', e.target.value)}
                placeholder="+919876543210"
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem' }}
              />
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
        </div>
      </main>
    </div>
  );
}
