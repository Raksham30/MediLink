import { useEffect, useState } from 'react';

const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';
const APPOINTMENT_API_URL = import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

function DoctorPanel({ doctorId }) {
  const [hospital, setHospital] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [loadingHospital, setLoadingHospital] = useState(true);
  const [loadingAppointments, setLoadingAppointments] = useState(true);
  const [hospitalError, setHospitalError] = useState(null);
  const [appointmentsError, setAppointmentsError] = useState(null);

  useEffect(() => {
    const fetchHospital = async () => {
      try {
        const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals/by-doctor/${doctorId}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.message || 'No hospital assigned');
        }
        setHospital(data.data);
      } catch (err) {
        setHospitalError(err.message);
      } finally {
        setLoadingHospital(false);
      }
    };

    const fetchAppointments = async () => {
      try {
        const res = await fetch(`${APPOINTMENT_API_URL}/api/appointments/doctor/${doctorId}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.message || 'Failed to fetch appointments');
        }
        setAppointments(data.data || []);
      } catch (err) {
        setAppointmentsError(err.message);
      } finally {
        setLoadingAppointments(false);
      }
    };

    if (doctorId) {
      fetchHospital();
      fetchAppointments();
    }
  }, [doctorId]);

  return (
    <div style={{ marginTop: '2rem', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      <div style={{ border: '1px solid #e2e8f0', padding: '1.5rem', borderRadius: '8px', backgroundColor: '#f8fafc' }}>
        <h2 style={{ margin: '0 0 1rem 0', color: '#1e293b' }}>Your Assigned Hospital</h2>
        {loadingHospital ? (
          <p>Loading hospital details...</p>
        ) : hospitalError ? (
          <p style={{ color: '#dc2626', margin: 0 }}><strong>Status:</strong> {hospitalError}</p>
        ) : hospital ? (
          <div>
            <p style={{ margin: '0 0 0.5rem 0' }}><strong>Name:</strong> {hospital.name}</p>
            <p style={{ margin: 0 }}><strong>Address:</strong> {hospital.address || 'N/A'}</p>
          </div>
        ) : (
          <p style={{ margin: 0 }}>No hospital assigned</p>
        )}
      </div>

      <div style={{ border: '1px solid #e2e8f0', padding: '1.5rem', borderRadius: '8px', backgroundColor: '#f8fafc' }}>
        <h2 style={{ margin: '0 0 1rem 0', color: '#1e293b' }}>Your Appointments</h2>
        {loadingAppointments ? (
          <p>Loading appointments...</p>
        ) : appointmentsError ? (
          <p style={{ color: '#dc2626', margin: 0 }}>Failed to load appointments: {appointmentsError}</p>
        ) : (
          <div>
            {appointments.length === 0 ? (
              <p style={{ margin: 0, fontStyle: 'italic', color: '#64748b' }}>No appointments yet</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
                {appointments.map((appt) => (
                  <li key={appt._id} style={{ marginBottom: '0.5rem' }}>
                    <strong>Date:</strong> {new Date(appt.date).toLocaleString()} | <strong>Patient ID:</strong> <code style={{ fontSize: '0.8rem' }}>{appt.patientId}</code> | <strong>Status:</strong> <span className={`badge ${appt.status}`}>{appt.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default DoctorPanel;