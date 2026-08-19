import React from 'react';
import { Building2, X, Info } from 'lucide-react';

export default function AddHospitalModal({ isOpen, onClose }) {
  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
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
              <Building2 size={20} />
            </div>
            <h3 className="modal-title">Hospital Onboarding</h3>
          </div>
          <button
            onClick={onClose}
            className="btn btn-secondary btn-sm"
            style={{ padding: '0.25rem', border: 'none', background: 'transparent' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <div className="alert alert-info" style={{ marginBottom: '1.25rem' }}>
            <Info size={20} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong>Feature Coming Soon</strong>
              <p style={{ marginTop: '0.25rem' }}>
                New hospital registration and onboarding will be managed through a dedicated platform portal in an upcoming release.
              </p>
            </div>
          </div>

          <p style={{ color: 'var(--slate-600)', fontSize: '0.9375rem', lineHeight: '1.5' }}>
            Currently, hospitals and their administrative ownership are provisioned during initial organization setup. To request onboarding for an additional facility, please contact your system administrator.
          </p>
        </div>

        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>
            Got it, thanks
          </button>
        </div>
      </div>
    </div>
  );
}
