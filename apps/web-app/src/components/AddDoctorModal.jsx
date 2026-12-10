import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserPlus, X, Key, Check, Copy, AlertTriangle, AlertCircle, RefreshCw } from 'lucide-react';

const AUTH_API_URL = import.meta.env.VITE_AUTH_API_URL || 'http://localhost:5001';
const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';

export default function AddDoctorModal({ isOpen, onClose, hospital, onDoctorAdded }) {
  const { accessToken } = useAuth() || {};
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [specialization, setSpecialization] = useState(
    hospital?.departments?.[0] || 'General Medicine'
  );
  const [customSpecialization, setCustomSpecialization] = useState('');

  const [loading, setLoading] = useState(false);
  const [retryingLink, setRetryingLink] = useState(false);
  const [error, setError] = useState(null);
  const [partialFailure, setPartialFailure] = useState(null);
  const [successData, setSuccessData] = useState(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  // Helper to generate a random compliant password
  const generateTempPassword = () => {
    const charsUpper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const charsLower = 'abcdefghijkmnpqrstuvwxyz';
    const charsNum = '23456789';
    const charsSym = '!@#$%&*';

    let pass = 'Doc@';
    for (let i = 0; i < 3; i++) pass += charsUpper[Math.floor(Math.random() * charsUpper.length)];
    for (let i = 0; i < 3; i++) pass += charsLower[Math.floor(Math.random() * charsLower.length)];
    for (let i = 0; i < 2; i++) pass += charsNum[Math.floor(Math.random() * charsNum.length)];
    pass += charsSym[Math.floor(Math.random() * charsSym.length)];

    setPassword(pass);
    setShowPassword(true);
  };

  const finalSpecialization =
    specialization === 'CUSTOM' ? customSpecialization.trim() : specialization;

  // Reset form
  const handleClose = () => {
    setName('');
    setEmail('');
    setPassword('');
    setError(null);
    setPartialFailure(null);
    setSuccessData(null);
    setCopied(false);
    onClose();
  };

  // 2-Step Doctor Creation Flow
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !password.trim()) {
      setError('Please fill in all required fields');
      return;
    }

    if (specialization === 'CUSTOM' && !customSpecialization.trim()) {
      setError('Please enter a custom specialization name');
      return;
    }

    setLoading(true);
    setError(null);
    setPartialFailure(null);

    let createdDoctorId = null;

    // STEP 1: Register doctor in Auth Service
    try {
      const authRes = await fetch(`${AUTH_API_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password: password,
          role: 'doctor',
        }),
      });

      const authData = await authRes.json();

      if (!authRes.ok) {
        if (authData.errors && authData.errors.length > 0) {
          throw new Error(authData.errors.map((e) => e.message).join('. '));
        }
        throw new Error(authData.message || 'Failed to create doctor auth credentials');
      }

      createdDoctorId = authData.data.user.id;
    } catch (authErr) {
      setError(`Auth Account Creation Failed: ${authErr.message}`);
      setLoading(false);
      return;
    }

    // STEP 2: Link doctor in Hospital Service
    try {
      const hospRes = await fetch(`${HOSPITAL_API_URL}/api/hospitals/${hospital._id}/doctors`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          doctorId: createdDoctorId,
          name: name.trim(),
          specialization: finalSpecialization || 'General Medicine',
        }),
      });

      const hospData = await hospRes.json();

      if (!hospRes.ok) {
        throw new Error(hospData.message || 'Hospital service link failed');
      }

      // Complete Success
      setSuccessData({
        name: name.trim(),
        email: email.trim(),
        password: password,
        specialization: finalSpecialization || 'General Medicine',
        doctorId: createdDoctorId,
      });

      if (onDoctorAdded) {
        onDoctorAdded(hospData.data);
      }
    } catch (hospErr) {
      // PARTIAL FAILURE: Step 1 succeeded, Step 2 failed
      setPartialFailure({
        doctorId: createdDoctorId,
        name: name.trim(),
        email: email.trim(),
        password: password,
        specialization: finalSpecialization || 'General Medicine',
        errorMessage: hospErr.message,
      });
    } finally {
      setLoading(false);
    }
  };

  // Retry Linking to Hospital after partial failure
  const handleRetryLinking = async () => {
    if (!partialFailure) return;
    setRetryingLink(true);
    setError(null);

    try {
      const hospRes = await fetch(`${HOSPITAL_API_URL}/api/hospitals/${hospital._id}/doctors`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({
          doctorId: partialFailure.doctorId,
          name: partialFailure.name,
          specialization: partialFailure.specialization,
        }),
      });

      const hospData = await hospRes.json();

      if (!hospRes.ok) {
        throw new Error(hospData.message || 'Hospital service link retry failed');
      }

      // Success after retry
      setSuccessData({
        name: partialFailure.name,
        email: partialFailure.email,
        password: partialFailure.password,
        specialization: partialFailure.specialization,
        doctorId: partialFailure.doctorId,
      });
      setPartialFailure(null);

      if (onDoctorAdded) {
        onDoctorAdded(hospData.data);
      }
    } catch (err) {
      setError(`Retry linking failed: ${err.message}`);
    } finally {
      setRetryingLink(false);
    }
  };

  const copyCredentials = () => {
    const creds = successData || partialFailure;
    if (!creds) return;
    const text = `MediLink Doctor Login Credentials:\nEmail: ${creds.email}\nPassword: ${creds.password}\nSpecialization: ${creds.specialization}\nDoctor ID: ${creds.doctorId}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="modal-overlay" onClick={handleClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '540px' }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '8px',
              backgroundColor: 'var(--primary-50)',
              color: 'var(--primary-700)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <UserPlus size={20} />
            </div>
            <div>
              <h3 className="modal-title">Add Doctor to Hospital</h3>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                {hospital?.name}
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="btn btn-secondary btn-sm"
            style={{ padding: '0.25rem', border: 'none', background: 'transparent' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {/* Success State */}
          {successData ? (
            <div>
              <div className="alert alert-success" style={{ marginBottom: '1.25rem' }}>
                <Check size={20} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong>Doctor Account Created & Linked!</strong>
                  <p style={{ marginTop: '0.25rem' }}>
                    Dr. {successData.name} has been registered and assigned to {hospital?.name}.
                  </p>
                </div>
              </div>

              <div style={{
                backgroundColor: 'var(--slate-50)',
                border: '1px solid var(--slate-200)',
                borderRadius: 'var(--radius-md)',
                padding: '1.25rem',
                marginBottom: '1.25rem',
              }}>
                <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--slate-700)', marginBottom: '0.75rem' }}>
                  Doctor Login Credentials
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.875rem' }}>
                  <div><strong>Name:</strong> {successData.name}</div>
                  <div><strong>Email / Login:</strong> <code>{successData.email}</code></div>
                  <div><strong>Password:</strong> <code>{successData.password}</code></div>
                  <div><strong>Specialization:</strong> {successData.specialization}</div>
                  <div><strong>Doctor ID:</strong> <span className="code-chip">{successData.doctorId}</span></div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button
                  type="button"
                  className="btn btn-outline-primary"
                  onClick={copyCredentials}
                  style={{ flex: 1 }}
                >
                  {copied ? <Check size={16} /> : <Copy size={16} />}
                  <span>{copied ? 'Credentials Copied!' : 'Copy Credentials'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleClose}
                  style={{ flex: 1 }}
                >
                  Done
                </button>
              </div>
            </div>
          ) : partialFailure ? (
            /* Partial Failure State */
            <div>
              <div className="alert alert-warning" style={{ marginBottom: '1.25rem' }}>
                <AlertTriangle size={22} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong>Partial Failure: Account Created but Not Linked</strong>
                  <p style={{ marginTop: '0.25rem' }}>
                    The login account for <strong>{partialFailure.name}</strong> ({partialFailure.email}) was created in Auth Service, but linking to the hospital failed:
                  </p>
                  <p style={{ marginTop: '0.375rem', color: 'var(--danger-700)', fontWeight: 600 }}>
                    "{partialFailure.errorMessage}"
                  </p>
                </div>
              </div>

              <div style={{
                backgroundColor: 'var(--slate-50)',
                border: '1px solid var(--slate-200)',
                borderRadius: 'var(--radius-md)',
                padding: '1rem',
                marginBottom: '1.25rem',
                fontSize: '0.875rem',
              }}>
                <p style={{ marginBottom: '0.5rem' }}><strong>Preserved Account Details:</strong></p>
                <div><strong>Doctor ID:</strong> <span className="code-chip">{partialFailure.doctorId}</span></div>
                <div style={{ marginTop: '0.25rem' }}><strong>Email:</strong> {partialFailure.email}</div>
                <div style={{ marginTop: '0.25rem' }}><strong>Specialization:</strong> {partialFailure.specialization}</div>
              </div>

              {error && <div className="alert alert-error">{error}</div>}

              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleRetryLinking}
                  disabled={retryingLink}
                  style={{ flex: 1 }}
                >
                  <RefreshCw size={16} className={retryingLink ? 'spin' : ''} />
                  <span>{retryingLink ? 'Retrying Link...' : 'Retry Linking to Hospital'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={copyCredentials}
                >
                  <Copy size={16} />
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Input Form */
            <form onSubmit={handleSubmit}>
              {error && (
                <div className="alert alert-error">
                  <AlertCircle size={18} style={{ flexShrink: 0 }} />
                  <div>{error}</div>
                </div>
              )}

              <div className="form-group">
                <label className="form-label" htmlFor="doctor-name">
                  Full Name <span style={{ color: 'var(--danger-600)' }}>*</span>
                </label>
                <input
                  id="doctor-name"
                  type="text"
                  className="form-input"
                  placeholder="e.g. Dr. Sarah Connor"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="doctor-email">
                  Email Address (Login Username) <span style={{ color: 'var(--danger-600)' }}>*</span>
                </label>
                <input
                  id="doctor-email"
                  type="email"
                  className="form-input"
                  placeholder="e.g. sarah.connor@medilink.dev"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
                  <label className="form-label" htmlFor="doctor-password" style={{ margin: 0 }}>
                    Password <span style={{ color: 'var(--danger-600)' }}>*</span>
                  </label>
                  <button
                    type="button"
                    onClick={generateTempPassword}
                    className="btn btn-sm btn-outline-primary"
                    style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                  >
                    <Key size={13} />
                    <span>Generate Temp Password</span>
                  </button>
                </div>
                <input
                  id="doctor-password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-input"
                  placeholder="Min 8 chars, 1 uppercase, 1 lowercase, 1 digit"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                  <p className="form-hint">Must contain min 8 chars with uppercase, lowercase, and digit.</p>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{ background: 'none', border: 'none', color: 'var(--primary-600)', fontSize: '0.75rem', cursor: 'pointer' }}
                  >
                    {showPassword ? 'Hide password' : 'Show password'}
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="doctor-specialization">
                  Department / Specialization
                </label>
                <select
                  id="doctor-specialization"
                  className="form-select"
                  value={specialization}
                  onChange={(e) => setSpecialization(e.target.value)}
                >
                  {hospital?.departments?.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                  <option value="General Medicine">General Medicine</option>
                  <option value="Cardiology">Cardiology</option>
                  <option value="Neurology">Neurology</option>
                  <option value="Pediatrics">Pediatrics</option>
                  <option value="Orthopedics">Orthopedics</option>
                  <option value="Dermatology">Dermatology</option>
                  <option value="CUSTOM">+ Other Custom Specialization</option>
                </select>
              </div>

              {specialization === 'CUSTOM' && (
                <div className="form-group">
                  <label className="form-label" htmlFor="custom-specialization">
                    Custom Specialization Name <span style={{ color: 'var(--danger-600)' }}>*</span>
                  </label>
                  <input
                    id="custom-specialization"
                    type="text"
                    className="form-input"
                    placeholder="e.g. Endocrinology"
                    value={customSpecialization}
                    onChange={(e) => setCustomSpecialization(e.target.value)}
                    required
                  />
                </div>
              )}

              <div className="modal-footer" style={{ padding: '1rem 0 0 0', background: 'transparent' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleClose}
                  disabled={loading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={loading}
                >
                  {loading ? 'Creating Doctor Account...' : 'Create & Assign Doctor'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
