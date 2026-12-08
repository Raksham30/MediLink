import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, Clock, X, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../utils/api';

const APPOINTMENT_API_URL =
  import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

function getTodayStr() {
  const d = new Date();
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().split('T')[0];
}

export default function RescheduleModal({
  isOpen,
  appointment,
  onClose,
  onRescheduled,
}) {
  const { accessToken, refreshAccessToken } = useAuth() || {};
  const [date, setDate] = useState(getTodayStr);
  const [slots, setSlots] = useState([]);
  const [selectedDatetime, setSelectedDatetime] = useState('');
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isOpen || !appointment?.doctorId || !date) return;
    let active = true;
    setLoadingSlots(true);
    setError(null);
    setSelectedDatetime('');

    const tzOffset = new Date().getTimezoneOffset();
    fetch(
      `${APPOINTMENT_API_URL}/api/appointments/slots?doctorId=${encodeURIComponent(
        appointment.doctorId
      )}&date=${encodeURIComponent(date)}&timezoneOffset=${encodeURIComponent(tzOffset)}`
    )
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!active) return;
        if (!ok) throw new Error(d.message || 'Failed to load slots');
        setSlots((d.data?.slots || []).filter((s) => s.status === 'available'));
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load available slots.');
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, appointment?.doctorId, date]);

  if (!isOpen || !appointment) return null;

  const handleConfirm = async () => {
    if (!selectedDatetime || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await authFetch(
        `${APPOINTMENT_API_URL}/api/appointments/${appointment._id}/reschedule`,
        {
          method: 'POST',
          body: JSON.stringify({ newDate: selectedDatetime }),
        },
        { accessToken, refreshAccessToken }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to reschedule appointment.');
      }
      if (onRescheduled) onRescheduled(data.data);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to reschedule appointment.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Reschedule appointment">
      <div className="modal-content" style={{ maxWidth: '480px' }}>
        <div className="modal-header">
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Calendar size={18} />
            <span>Reschedule Appointment</span>
          </h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="form-group">
            <label className="form-label" htmlFor="reschedule-date">
              Select New Date
            </label>
            <input
              id="reschedule-date"
              type="date"
              className="form-input"
              min={getTodayStr()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          <div>
            <div className="form-label">Available Slots</div>
            {loadingSlots ? (
              <p style={{ color: 'var(--slate-500)', margin: 0 }}>Loading available slots...</p>
            ) : slots.length === 0 ? (
              <p style={{ color: 'var(--slate-500)', margin: 0 }}>No available slots on this date.</p>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {slots.map((slot) => {
                  const selected = selectedDatetime === slot.datetime;
                  return (
                    <button
                      key={slot.datetime}
                      type="button"
                      className={`btn btn-sm ${selected ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setSelectedDatetime(slot.datetime)}
                    >
                      <Clock size={13} />
                      <span>{slot.time}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {error && (
            <div className="alert alert-danger" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selectedDatetime || submitting}
            onClick={handleConfirm}
          >
            {submitting ? 'Rescheduling...' : 'Confirm Reschedule'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
