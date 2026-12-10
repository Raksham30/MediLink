import React from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Calendar,
  Clock,
  MapPin,
  Star,
  Stethoscope,
  UserCheck,
} from 'lucide-react';
import { formatFeeDisplay } from '../../utils/currency.js';
import { formatBookingHandoffUrl } from '../../utils/aiApi.js';

function getInitials(name) {
  const parts = String(name || 'DR')
    .replace(/^Dr\.?\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'DR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatDistanceText(distanceKm, distanceMode) {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm)) {
    return null;
  }
  const rounded = distanceKm < 10 ? distanceKm.toFixed(1) : Math.round(distanceKm);
  if (distanceMode === 'city_centre') {
    return `${rounded} km from city centre`;
  }
  return `${rounded} km away`;
}

export default function DoctorRecommendationCard({ doctor }) {
  if (!doctor) return null;

  const bookingUrl = formatBookingHandoffUrl({
    hospitalId: doctor.hospitalId,
    categoryId: doctor.categoryId,
    doctorId: doctor.doctorId,
  });

  const distanceText = formatDistanceText(doctor.distanceKm, doctor.distanceMode);
  const feeText =
    doctor.fee && typeof doctor.fee.amount === 'number'
      ? formatFeeDisplay(doctor.fee.amount)
      : 'Fee at hospital';

  const hasRating = typeof doctor.rating === 'number' && Number.isFinite(doctor.rating);

  return (
    <article className="ai-doc-card" data-testid="ai-doctor-card">
      <div className="ai-doc-card-top">
        <div className="ai-doc-avatar" aria-hidden="true">
          {doctor.photoUrl ? (
            <img src={doctor.photoUrl} alt={doctor.name} />
          ) : (
            <span>{getInitials(doctor.name)}</span>
          )}
        </div>

        <div className="ai-doc-identity">
          <div className="ai-doc-name-row">
            <h4 className="ai-doc-name">{doctor.name}</h4>
            {doctor.isDemo && (
              <span className="ai-badge-demo" title="Sample demo doctor profile">
                Demo Doctor
              </span>
            )}
          </div>
          <div className="ai-doc-spec">
            <Stethoscope size={14} aria-hidden="true" />
            <span>{doctor.specialization}</span>
            {typeof doctor.experienceYears === 'number' && (
              <span className="ai-doc-exp">• {doctor.experienceYears} yrs exp</span>
            )}
          </div>
          <div className="ai-doc-hospital">
            <Building2 size={14} aria-hidden="true" />
            <span>{doctor.hospitalName}</span>
          </div>
        </div>
      </div>

      <div className="ai-doc-meta-grid">
        <div className="ai-doc-meta-item">
          <Star size={14} className="ai-star-icon" aria-hidden="true" />
          {hasRating ? (
            <span>
              <strong>{doctor.rating.toFixed(1)}</strong>{' '}
              {doctor.isSampleRating ? (
                <span className="ai-muted">(sample rating)</span>
              ) : (
                <span className="ai-muted">({doctor.reviewCount || 0} reviews)</span>
              )}
            </span>
          ) : (
            <span className="ai-muted">Not rated yet</span>
          )}
        </div>

        <div className="ai-doc-meta-item">
          <span className="ai-fee-pill">{feeText}</span>
        </div>

        {distanceText && (
          <div className="ai-doc-meta-item">
            <MapPin size={14} aria-hidden="true" />
            <span>{distanceText}</span>
          </div>
        )}

        <div className="ai-doc-meta-item">
          <Clock size={14} aria-hidden="true" />
          {doctor.nextAvailableSlot ? (
            <span>
              Next: <strong>{doctor.nextAvailableSlot.date}</strong> at{' '}
              <strong>{doctor.nextAvailableSlot.time}</strong>
            </span>
          ) : (
            <span className="ai-muted">
              {doctor.availabilityStatus === 'UNAVAILABLE'
                ? 'Availability check unavailable'
                : 'No slots in next 7 days'}
            </span>
          )}
        </div>
      </div>

      {Array.isArray(doctor.recommendationReasons) &&
        doctor.recommendationReasons.length > 0 && (
          <ul className="ai-doc-reasons">
            {doctor.recommendationReasons.map((reason, idx) => (
              <li key={idx}>
                <UserCheck size={12} aria-hidden="true" />
                <span>{reason}</span>
              </li>
            ))}
          </ul>
        )}

      <div className="ai-doc-actions">
        <Link
          to={`/doctors/${encodeURIComponent(doctor.doctorId)}`}
          className="btn btn-secondary btn-sm"
        >
          View Profile
        </Link>
        <Link to={bookingUrl} className="btn btn-primary btn-sm">
          <Calendar size={14} aria-hidden="true" />
          <span>Book Appointment</span>
        </Link>
      </div>
    </article>
  );
}
