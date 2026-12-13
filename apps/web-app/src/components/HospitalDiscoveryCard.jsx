import React from 'react';
import { Building2, MapPin, Star, Stethoscope } from 'lucide-react';
import { formatDistanceLabel } from '../utils/locationsApi';

export default function HospitalDiscoveryCard({ hospital, mode, onViewDoctors, busy = false }) {
  const distanceText = formatDistanceLabel(hospital.distanceMeters, mode);
  const locationParts = [hospital.locality, distanceText].filter(Boolean);
  const locationLine =
    locationParts.length > 0
      ? locationParts.join(' · ')
      : [hospital.city, hospital.state].filter(Boolean).join(', ') || 'Location available';

  const specs = Array.isArray(hospital.specializations) ? hospital.specializations : [];
  const visibleSpecs = specs.slice(0, 2);
  const extraCount = Math.max(0, specs.length - 2);

  const ratingText =
    hospital.rating !== null && hospital.rating !== undefined
      ? `★ ${hospital.rating} · ${hospital.totalDoctors || 0} doctor${hospital.totalDoctors === 1 ? '' : 's'}`
      : `Not rated yet · ${hospital.totalDoctors || 0} doctor${hospital.totalDoctors === 1 ? '' : 's'}`;

  return (
    <article
      className="card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        height: '100%',
        padding: '0',
        overflow: 'hidden',
        borderRadius: '16px',
        border: '1px solid #e2e8f0',
        background: '#ffffff',
      }}
    >
      <div>
        {/* Hospital visual header / fallback illustration */}
        <div
          style={{
            height: '112px',
            background: 'linear-gradient(135deg, #f0fdfa 0%, #ccfbf1 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            position: 'relative',
          }}
        >
          {hospital.image ? (
            <img
              src={hospital.image}
              alt={hospital.name}
              loading="lazy"
              style={{ width: '100%', height: '100%', objectFit: 'cover', position: 'absolute', inset: 0 }}
            />
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '12px',
                  background: '#ffffff',
                  color: '#0d9488',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 4px 12px rgba(13, 148, 136, 0.12)',
                }}
              >
                <Building2 size={24} aria-hidden="true" />
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0f766e', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {hospital.type || 'General Hospital'}
                </div>
                {hospital.city && (
                  <div style={{ fontSize: '0.82rem', color: '#334155', fontWeight: 600 }}>
                    {hospital.city}{hospital.state ? `, ${hospital.state}` : ''}
                  </div>
                )}
              </div>
            </div>
          )}

          {hospital.isDemo && (
            <span
              style={{
                position: 'relative',
                zIndex: 1,
                fontSize: '0.7rem',
                fontWeight: 700,
                padding: '3px 9px',
                borderRadius: '999px',
                background: '#fef3c7',
                color: '#b45309',
                border: '1px solid #fde68a',
                whiteSpace: 'nowrap',
              }}
            >
              Demo Hospital
            </span>
          )}
        </div>

        {/* Body */}
        <div style={{ padding: '16px 18px 10px' }}>
          <h3
            title={hospital.name}
            style={{
              margin: '0 0 6px',
              fontSize: '1.05rem',
              fontWeight: 700,
              color: '#0f172a',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              minHeight: '2.6em',
            }}
          >
            {hospital.name}
          </h3>

          <div
            title={distanceText ? 'Approximate straight-line distance.' : undefined}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.84rem',
              color: '#475569',
              marginBottom: '8px',
            }}
          >
            <MapPin size={14} style={{ color: '#0d9488', flexShrink: 0 }} aria-hidden="true" />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {locationLine}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.84rem',
              fontWeight: 600,
              color: hospital.rating !== null && hospital.rating !== undefined ? '#0f172a' : '#64748b',
              marginBottom: '12px',
            }}
          >
            <Star
              size={14}
              style={{
                color: hospital.rating !== null && hospital.rating !== undefined ? '#f59e0b' : '#94a3b8',
                fill: hospital.rating !== null && hospital.rating !== undefined ? '#f59e0b' : 'none',
                flexShrink: 0,
              }}
              aria-hidden="true"
            />
            <span>{ratingText}</span>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'nowrap',
              overflow: 'hidden',
              alignItems: 'center',
              gap: '6px',
              minHeight: '28px',
            }}
          >
            {visibleSpecs.map((spec) => (
              <span
                key={spec}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: '#f1f5f9',
                  color: '#334155',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                <Stethoscope size={11} aria-hidden="true" />
                <span>{spec}</span>
              </span>
            ))}
            {extraCount > 0 && (
              <span
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: '#f0fdfa',
                  color: '#0f766e',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                +{extraCount} more
              </span>
            )}
          </div>
        </div>
      </div>

      <div style={{ padding: '12px 18px 18px' }}>
        <button
          type="button"
          disabled={busy}
          onClick={() => onViewDoctors(hospital)}
          style={{
            width: '100%',
            padding: '10px 14px',
            borderRadius: '10px',
            border: 'none',
            background: '#0d9488',
            color: '#ffffff',
            fontWeight: 700,
            fontSize: '0.9rem',
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.7 : 1,
          }}
        >
          {busy ? 'Loading Doctors...' : 'View Doctors'}
        </button>
      </div>
    </article>
  );
}
