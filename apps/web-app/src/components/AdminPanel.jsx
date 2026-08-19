import { useEffect, useState } from 'react';

const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';

function AdminPanel({ adminId }) {
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
 console.log("🔥 ADMINPANEL FILE LOADED");
  useEffect(() => {
    const fetchHospitals = async () => {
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
    };

    if (adminId) {
      fetchHospitals();
    }
  }, [adminId]);

  if (loading) return <div style={{ margin: '1rem 0' }}>Loading hospitals...</div>;
  if (error) return <div className="error-banner">Failed to load hospitals: {error}</div>;

  return (
    <div style={{ marginTop: '2rem' }}>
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