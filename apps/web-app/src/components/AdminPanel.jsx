import { useEffect, useState, useCallback } from 'react';

const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';

function AdminPanel({ adminId }) {
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Add Hospital Form State
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [departments, setDepartments] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(null);
  const [submitError, setSubmitError] = useState(null);

  console.log("🔥 ADMINPANEL FILE LOADED");

  const fetchHospitals = useCallback(async () => {
    console.log("🔥 ADMIN PANEL EFFECT RUNNING");
    console.log("🔥 adminId =", adminId);
    console.log("🔥 API =", HOSPITAL_API_URL);

    try {
      setLoading(true);
      setError(null);

      const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals/by-admin/${adminId}`);
      const data = await res.json();

      if (!res.ok) {
        if (res.status === 404) {
          setHospitals([]);
          return;
        }
        throw new Error(data.message || 'Failed to fetch hospitals');
      }

      setHospitals(data.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminId]);

  useEffect(() => {
    if (adminId) {
      fetchHospitals();
    }
  }, [adminId, fetchHospitals]);

  const handleAddHospital = async (e) => {
    e.preventDefault();
    setSubmitSuccess(null);
    setSubmitError(null);

    if (!name.trim()) {
      setSubmitError('Hospital name is required');
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        name: name.trim(),
        address: address.trim(),
        adminId,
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

      const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to create hospital');
      }

      setSubmitSuccess(data.message || 'Hospital created successfully');
      setName('');
      setAddress('');
      setDepartments('');
      await fetchHospitals();
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div style={{ margin: '1rem 0' }}>Loading hospitals...</div>;
  if (error) return <div className="error-banner">Failed to load hospitals: {error}</div>;

  return (
    <div style={{ marginTop: '2rem' }}>
      <div style={{ marginBottom: '2rem', padding: '1.5rem', border: '1px solid #e2e8f0', borderRadius: '8px', backgroundColor: '#ffffff' }}>
        <h3 style={{ margin: '0 0 1rem 0', color: '#1e293b' }}>Add Hospital</h3>

        {submitError && (
          <div className="error-banner" style={{ marginBottom: '1rem' }}>
            {submitError}
          </div>
        )}

        {submitSuccess && (
          <div style={{ backgroundColor: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857', padding: '0.75rem 1rem', borderRadius: '6px', marginBottom: '1rem', fontSize: '0.875rem' }}>
            {submitSuccess}
          </div>
        )}

        <form onSubmit={handleAddHospital} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.25rem', fontWeight: 600, fontSize: '0.875rem', color: '#334155' }}>
              Hospital Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. City Care Hospital"
              style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.875rem' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '0.25rem', fontWeight: 600, fontSize: '0.875rem', color: '#334155' }}>
              Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. 123 Health Ave, Metro City"
              style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.875rem' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', marginBottom: '0.25rem', fontWeight: 600, fontSize: '0.875rem', color: '#334155' }}>
              Departments (comma-separated, optional)
            </label>
            <input
              type="text"
              value={departments}
              onChange={(e) => setDepartments(e.target.value)}
              placeholder="e.g. Cardiology, Pediatrics, Neurology"
              style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.875rem' }}
            />
          </div>

          <div>
            <button
              type="submit"
              disabled={submitting}
              style={{
                padding: '0.5rem 1.25rem',
                backgroundColor: submitting ? '#94a3b8' : '#059669',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                fontWeight: 600,
                fontSize: '0.875rem',
                cursor: submitting ? 'not-allowed' : 'pointer',
              }}
            >
              {submitting ? 'Adding...' : 'Add Hospital'}
            </button>
          </div>
        </form>
      </div>

      <h2>Your Hospital</h2>
      {hospitals.length === 0 ? (
        <p>No hospital is linked to your account yet.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', marginTop: '1rem' }}>
          {hospitals.map((hospital) => (
            <div key={hospital._id} className="hospital-card" style={{ border: '1px solid #e2e8f0', padding: '1.5rem', borderRadius: '8px', backgroundColor: '#f8fafc' }}>
              <h3 style={{ margin: '0 0 0.5rem 0', color: '#1e293b' }}>{hospital.name}</h3>
              <p style={{ margin: '0 0 1rem 0', color: '#64748b' }}><strong>Address:</strong> {hospital.address || 'N/A'}</p>

              <h4 style={{ margin: '0 0 0.5rem 0', color: '#475569' }}>Doctors assigned:</h4>
              {hospital.doctors && hospital.doctors.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: '1.25rem', color: '#334155' }}>
                  {hospital.doctors.map((doctor) => (
                    <li key={doctor.doctorId} style={{ marginBottom: '0.25rem' }}>
                      <strong>{doctor.name}</strong> — <span style={{ color: '#4f46e5' }}>{doctor.specialization}</span> (ID: <code style={{ fontSize: '0.8rem' }}>{doctor.doctorId}</code>)
                    </li>
                  ))}
                </ul>
              ) : (
                <p style={{ margin: 0, color: '#94a3b8', fontStyle: 'italic' }}>No doctors assigned</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default AdminPanel;