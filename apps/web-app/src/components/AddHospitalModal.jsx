import React, { useState } from 'react';
import { Building2, X, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { rupeesToPaise } from '../utils/currency';

const HOSPITAL_API_URL =
  import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';

export default function AddHospitalModal({ isOpen = true, onClose, onHospitalAdded }) {
  const { user, accessToken } = useAuth();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [departments, setDepartments] = useState('');
  const [defaultFeeRupees, setDefaultFeeRupees] = useState('2');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Hospital name is required.');
      return;
    }

    if (!user?.id) {
      setError('Admin user information is missing.');
      return;
    }

    const feeCheck = rupeesToPaise(defaultFeeRupees);
    if (!feeCheck.valid) {
      setError(feeCheck.message);
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        name: name.trim(),
        address: address.trim(),
        adminId: user.id,
        defaultFee: feeCheck.paise,
      };

      if (departments.trim()) {
        const deptArray = departments
          .split(',')
          .map((d) => d.trim())
          .filter(Boolean);
        if (deptArray.length > 0) {
          payload.departments = deptArray;
        }
      }

      const headers = {
        'Content-Type': 'application/json',
      };
      if (accessToken) {
        headers['Authorization'] = `Bearer ${accessToken}`;
      }

      const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to create hospital.');
      }

      if (onHospitalAdded) {
        onHospitalAdded(data.data);
      } else if (onClose) {
        onClose();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '500px' }}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                backgroundColor: 'var(--primary-50)',
                color: 'var(--primary-700)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Building2 size={20} />
            </div>
            <h3 className="modal-title">Add New Hospital</h3>
          </div>
          <button
            onClick={onClose}
            className="btn btn-secondary btn-sm"
            style={{ padding: '0.25rem', border: 'none', background: 'transparent' }}
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && (
              <div className="alert alert-error" style={{ marginBottom: '1.25rem' }}>
                <AlertCircle size={18} style={{ flexShrink: 0 }} />
                <div>{error}</div>
              </div>
            )}

            <div className="form-group">
              <label className="form-label">
                Hospital Name <span style={{ color: 'var(--danger-500)' }}>*</span>
              </label>
              <input
                type="text"
                className="form-input"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. City Care Hospital"
              />
            </div>

            <div className="form-group">
              <label className="form-label">Address</label>
              <input
                type="text"
                className="form-input"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="e.g. 123 Health Ave, Metro City"
              />
            </div>

            <div className="form-group">
              <label className="form-label">Departments (comma-separated)</label>
              <input
                type="text"
                className="form-input"
                value={departments}
                onChange={(e) => setDepartments(e.target.value)}
                placeholder="e.g. Cardiology, Pediatrics, Neurology"
              />
              <span className="form-hint">
                Leave blank to use default departments (General Medicine, Cardiology, Pediatrics)
              </span>
            </div>

            <div className="form-group">
              <label className="form-label">Default Consultation Fee (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="form-input"
                value={defaultFeeRupees}
                onChange={(e) => setDefaultFeeRupees(e.target.value)}
                placeholder="2.00"
              />
              <span className="form-hint">
                Default is ₹2.00 (200 paise). Enter 0 for free consultations or at least ₹1.00.
              </span>
            </div>
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? 'Adding...' : 'Add Hospital'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
