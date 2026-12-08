import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  FAMILY_GENDERS,
  FAMILY_RELATIONSHIPS,
} from '../utils/familyMembersApi.js';

export const AUTHORIZATION_LABEL =
  "I am authorized to book on this person's behalf";

export default function FamilyMemberModal({
  isOpen = false,
  onClose,
  onSave,
  initialMember = null,
  isSaving = false,
  error = null,
}) {
  const isEdit = Boolean(initialMember);

  const [fullName, setFullName] = useState('');
  const [relationship, setRelationship] = useState('Mother');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [authorizationConfirmed, setAuthorizationConfirmed] = useState(false);
  const [localError, setLocalError] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setFullName(initialMember?.fullName || '');
    setRelationship(initialMember?.relationship || 'Mother');
    setPhoneNumber(initialMember?.phoneNumber || '');
    setDateOfBirth(
      initialMember?.dateOfBirth
        ? new Date(initialMember.dateOfBirth).toISOString().split('T')[0]
        : ''
    );
    setGender(initialMember?.gender || '');
    setEmergencyName(initialMember?.emergencyContact?.name || '');
    setEmergencyPhone(initialMember?.emergencyContact?.phoneNumber || '');
    setAuthorizationConfirmed(Boolean(isEdit));
    setLocalError(null);
  }, [isOpen, initialMember, isEdit]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);

    if (!fullName.trim()) {
      setLocalError('Full name is required.');
      return;
    }
    if (!relationship) {
      setLocalError('Relationship is required.');
      return;
    }
    if (!phoneNumber.trim()) {
      setLocalError('Contact phone number is required.');
      return;
    }
    if (!isEdit && !authorizationConfirmed) {
      setLocalError(`Please confirm: "${AUTHORIZATION_LABEL}".`);
      return;
    }

    const payload = {
      fullName: fullName.trim(),
      relationship,
      phoneNumber: phoneNumber.trim(),
      dateOfBirth: dateOfBirth || null,
      gender,
      emergencyContact: {
        name: emergencyName.trim(),
        phoneNumber: emergencyPhone.trim(),
      },
      ...(isEdit ? {} : { authorizationConfirmed: true }),
    };

    try {
      await onSave(payload);
    } catch (err) {
      setLocalError(err?.message || 'Failed to save family member.');
    }
  };

  const displayError = localError || error;

  const modalNode = (
    <div
      className="modal-overlay"
      onClick={() => {
        if (!isSaving && typeof onClose === 'function') onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="family-member-modal-title"
    >
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '520px' }}
      >
        <div className="modal-header">
          <h3 id="family-member-modal-title" className="modal-title">
            {isEdit ? 'Edit Family Member' : 'Add Family Member or Friend'}
          </h3>
          <button
            type="button"
            onClick={() => !isSaving && onClose?.()}
            disabled={isSaving}
            className="btn btn-secondary btn-sm"
            style={{ padding: '0.25rem', border: 'none', background: 'transparent' }}
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {displayError && (
              <div className="alert alert-error" role="alert">
                {displayError}
              </div>
            )}

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="fm-full-name">
                Full Name <span style={{ color: 'var(--danger-500)' }}>*</span>
              </label>
              <input
                id="fm-full-name"
                type="text"
                className="form-input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Sunita Sharma"
                disabled={isSaving}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="fm-relationship">
                  Relationship <span style={{ color: 'var(--danger-500)' }}>*</span>
                </label>
                <select
                  id="fm-relationship"
                  className="form-select"
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value)}
                  disabled={isSaving}
                  required
                >
                  {FAMILY_RELATIONSHIPS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="fm-phone">
                  Contact Phone <span style={{ color: 'var(--danger-500)' }}>*</span>
                </label>
                <input
                  id="fm-phone"
                  type="tel"
                  className="form-input"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="+91 98765 43210"
                  disabled={isSaving}
                  required
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="fm-dob">
                  Date of Birth
                </label>
                <input
                  id="fm-dob"
                  type="date"
                  className="form-input"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  disabled={isSaving}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="fm-gender">
                  Gender
                </label>
                <select
                  id="fm-gender"
                  className="form-select"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  disabled={isSaving}
                >
                  <option value="">Prefer not to specify</option>
                  {FAMILY_GENDERS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="fm-emg-name">
                  Emergency Contact Name
                </label>
                <input
                  id="fm-emg-name"
                  type="text"
                  className="form-input"
                  value={emergencyName}
                  onChange={(e) => setEmergencyName(e.target.value)}
                  placeholder="Optional"
                  disabled={isSaving}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="fm-emg-phone">
                  Emergency Contact Phone
                </label>
                <input
                  id="fm-emg-phone"
                  type="tel"
                  className="form-input"
                  value={emergencyPhone}
                  onChange={(e) => setEmergencyPhone(e.target.value)}
                  placeholder="Optional"
                  disabled={isSaving}
                />
              </div>
            </div>

            {!isEdit && (
              <label
                htmlFor="fm-auth-confirm"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.5rem',
                  background: 'var(--primary-50)',
                  border: '1px solid var(--primary-200)',
                  padding: '0.75rem',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.85rem',
                  color: 'var(--primary-900)',
                  cursor: 'pointer',
                }}
              >
                <input
                  id="fm-auth-confirm"
                  type="checkbox"
                  checked={authorizationConfirmed}
                  onChange={(e) => setAuthorizationConfirmed(e.target.checked)}
                  disabled={isSaving}
                  style={{ marginTop: '0.2rem' }}
                  required
                />
                <span>{AUTHORIZATION_LABEL}</span>
              </label>
            )}
          </div>

          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => !isSaving && onClose?.()}
              disabled={isSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSaving || (!isEdit && !authorizationConfirmed)}
            >
              {isSaving ? 'Saving...' : isEdit ? 'Save Changes' : 'Save Member'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
