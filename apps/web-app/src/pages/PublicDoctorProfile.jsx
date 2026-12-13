import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, CheckCircle2, HeartPulse, MapPin, Stethoscope } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getPublicDoctorProfile } from '../utils/reviewsApi.js';
import { resolvePublicAvatarUrl } from '../utils/profileApi.js';
import { formatINR } from '../utils/currency.js';
import {
  DoctorRatingBadge,
  DoctorReviewsSection,
  getDoctorInitials,
} from '../components/reviews/index.js';
import '../components/reviews.css';

/**
 * Public, unauthenticated doctor profile page displaying safe public doctor
 * metadata and the Ratings & Reviews section.
 */
export default function PublicDoctorProfile() {
  const { doctorId } = useParams();
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }
  const { user } = authContext || {};

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notFound, setNotFound] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!doctorId) return;
    try {
      setLoading(true);
      setError(null);
      setNotFound(false);
      const data = await getPublicDoctorProfile(doctorId);
      setProfile(data);
    } catch (err) {
      if (err?.status === 404) {
        setNotFound(true);
      } else {
        setError(err?.message || 'Unable to load doctor profile.');
      }
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  return (
    <div className="app-layout">
      <header className="navbar">
        <div className="navbar-inner">
          <Link to="/" className="brand-logo">
            <div className="brand-icon">
              <HeartPulse size={20} strokeWidth={2.5} />
            </div>
            <span>MediLink</span>
          </Link>

          <div className="nav-user-section">
            {user ? (
              <Link to="/" className="btn btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
                Dashboard
              </Link>
            ) : (
              <Link to="/login" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="public-doctor-profile" style={{ width: '100%' }}>
        <div style={{ marginBottom: '1rem' }}>
          <Link
            to={user ? '/' : '/login'}
            className="btn btn-secondary btn-sm"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
              textDecoration: 'none',
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{user ? 'Back to Dashboard' : 'Back to Sign In'}</span>
          </Link>
        </div>

        {loading && (
          <div className="review-section" role="status" aria-live="polite">
            <p className="review-muted">Loading doctor profile...</p>
          </div>
        )}

        {!loading && notFound && (
          <div className="review-section">
            <div className="review-empty-state">
              <h3>Doctor profile not found</h3>
              <p>The doctor profile you requested could not be found.</p>
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="review-section">
            <div className="review-error" role="alert">
              <p style={{ marginBottom: '0.65rem' }}>{error}</p>
              <button
                type="button"
                className="review-btn review-btn-secondary"
                onClick={loadProfile}
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {!loading && !notFound && !error && profile && (
          <>
            <section className="review-section" aria-label="Doctor Profile">
              <div className="review-person" style={{ marginBottom: 0 }}>
                {profile.photoUrl ? (
                  <img
                    src={resolvePublicAvatarUrl(profile.photoUrl)}
                    alt={`${profile.name} portrait`}
                    style={{
                      width: '64px',
                      height: '64px',
                      borderRadius: '50%',
                      objectFit: 'cover',
                      border: '2px solid #99f6e4',
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <span
                    className="review-avatar"
                    style={{ width: '64px', height: '64px', flexBasis: '64px', fontSize: '1.25rem' }}
                    aria-hidden="true"
                  >
                    {getDoctorInitials(profile.name)}
                  </span>
                )}
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <h1
                      style={{
                        margin: 0,
                        fontSize: 'clamp(1.35rem, 3vw, 1.75rem)',
                        color: '#123f37',
                      }}
                    >
                      {profile.name}
                    </h1>
                    {profile.isVerified && (
                      <span
                        title={profile.verifiedBadgeText || 'Professional credentials reviewed by MediLink.'}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          padding: '3px 10px',
                          borderRadius: '999px',
                          background: '#ecfdf5',
                          color: '#047857',
                          border: '1px solid #a7f3d0',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                        }}
                      >
                        <CheckCircle2 size={14} aria-hidden="true" />
                        <span>{profile.verifiedBadgeText || 'Professional credentials reviewed by MediLink.'}</span>
                      </span>
                    )}
                  </div>
                  <p
                    className="review-muted"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      fontWeight: 600,
                      marginTop: '0.25rem',
                    }}
                  >
                    <Stethoscope size={15} aria-hidden="true" />
                    <span>{profile.specialization}</span>
                    {profile.qualifications?.length > 0 && (
                      <span>· {profile.qualifications.join(', ')}</span>
                    )}
                    {typeof profile.experienceYears === 'number' && (
                      <span>· {profile.experienceYears}+ yrs exp</span>
                    )}
                  </p>
                  <div style={{ marginTop: '0.35rem' }}>
                    <DoctorRatingBadge ratingSummary={profile.ratingSummary} size={15} />
                  </div>
                  {profile.bio && (
                    <p style={{ margin: '0.55rem 0 0', fontSize: '0.92rem', color: '#334155', lineHeight: 1.5 }}>
                      {profile.bio}
                    </p>
                  )}
                  {profile.languages?.length > 0 && (
                    <p className="review-muted" style={{ margin: '0.4rem 0 0', fontSize: '0.84rem' }}>
                      Languages: {profile.languages.join(', ')}
                    </p>
                  )}
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '0.85rem',
                      marginTop: '0.4rem',
                    }}
                  >
                    {profile.hospitalName && (
                      <span
                        className="review-muted"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                      >
                        <Building2 size={14} aria-hidden="true" />
                        <span>{profile.hospitalName}</span>
                      </span>
                    )}
                    {profile.hospitalAddress && (() => {
                      const formattedAddress =
                        typeof profile.hospitalAddress === 'string'
                          ? profile.hospitalAddress
                          : [
                              profile.hospitalAddress.street,
                              profile.hospitalAddress.locality,
                              profile.hospitalAddress.city,
                              profile.hospitalAddress.state,
                              profile.hospitalAddress.pincode,
                              profile.hospitalAddress.country,
                            ]
                              .filter((part) => typeof part === 'string' && part.trim())
                              .join(', ');
                      if (!formattedAddress) return null;
                      return (
                        <span
                          className="review-muted"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                        >
                          <MapPin size={14} aria-hidden="true" />
                          <span>{formattedAddress}</span>
                        </span>
                      );
                    })()}
                    {typeof profile.consultationFee === 'number' && (
                      <span
                        className="review-muted"
                        style={{ fontWeight: 700, color: '#08786b' }}
                      >
                        Consultation Fee: {formatINR(profile.consultationFee)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </section>

            <DoctorReviewsSection
              doctorId={profile.doctorId || doctorId}
              initialSummary={profile.ratingSummary || null}
              pageSize={10}
            />
          </>
        )}
      </main>
    </div>
  );
}
