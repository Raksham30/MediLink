import { useState, useEffect } from 'react';

const AUTH_API_URL = import.meta.env.VITE_AUTH_API_URL || 'http://localhost:5001';
const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';
const APPOINTMENT_API_URL = import.meta.env.VITE_APPOINTMENT_API_URL || 'http://localhost:5003';

function AdminPanel() {
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchHospitals = async () => {
      try {
        const res = await fetch(`${HOSPITAL_API_URL}/api/hospitals`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.message || 'Failed to fetch hospitals');
        }
        setHospitals(data.data || []);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchHospitals();
  }, []);

  if (loading) return <div style={{ margin: '1rem 0' }}>Loading hospitals...</div>;
  if (error) return <div className="error-banner">Failed to load hospitals: {error}</div>;

  return (
    <div style={{ marginTop: '2rem' }}>
      <h2>All Registered Hospitals</h2>
      {hospitals.length === 0 ? (
        <p>No hospitals found in the database.</p>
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

export default function App() {
  const [accessToken, setAccessToken] = useState(null);
  const [user, setUser] = useState(null);
  const [activeTab, setActiveTab] = useState('login'); // 'login' | 'signup'
  
  // Form states
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  
  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');

  // Status & Error states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  // Fetch current user info with JWT access token
  const fetchUserInfo = async (token) => {
    try {
      const res = await fetch(`${AUTH_API_URL}/api/auth/me`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        credentials: 'include',
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to fetch user profile');
      }

      setUser(data.data.user);
    } catch (err) {
      setError(err.message);
      setAccessToken(null);
      setUser(null);
    }
  };

  // Handle Login
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const res = await fetch(`${AUTH_API_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include', // Critical for httpOnly refresh cookie
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Login failed');
      }

      const token = data.data.accessToken;
      setAccessToken(token);
      setUser(data.data.user);
      
      // Fetch fresh /me info
      await fetchUserInfo(token);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Handle Signup (Patient only)
  const handleSignup = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const res = await fetch(`${AUTH_API_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: signupName,
          email: signupEmail,
          password: signupPassword,
          role: 'patient', // Hardcoded patient role per spec
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        // If express-validator details are available
        if (data.errors && data.errors.length > 0) {
          throw new Error(data.errors.map((e) => e.message).join('. '));
        }
        throw new Error(data.message || 'Registration failed');
      }

      setMessage('Registration successful! Please log in.');
      setActiveTab('login');
      setLoginEmail(signupEmail);
      setLoginPassword('');
      setSignupName('');
      setSignupEmail('');
      setSignupPassword('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Handle Logout
  const handleLogout = async () => {
    setLoading(true);
    try {
      await fetch(`${AUTH_API_URL}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include', // Clear refresh token cookie
      });
    } catch (err) {
      console.error('Logout request failed:', err);
    } finally {
      setAccessToken(null);
      setUser(null);
      setLoading(false);
      setMessage('Logged out successfully');
    }
  };

  // Render Welcome Screen if logged in
  if (user) {
    const roleCapitalized = user.role.charAt(0).toUpperCase() + user.role.slice(1);
    
    return (
      <div className="container">
        <h1>Welcome, {roleCapitalized}</h1>
        <p className="subtitle">MediLink Role-Specific Dashboard</p>

        {error && <div className="error-banner">{error}</div>}

        <div className="user-details">
          <p><strong>Name:</strong> {user.name}</p>
          <p><strong>Email:</strong> {user.email}</p>
          <p>
            <strong>Role:</strong>{' '}
            <span className={`badge ${user.role}`}>{user.role}</span>
          </p>
          <p><strong>User ID:</strong> <code style={{ fontSize: '0.8rem' }}>{user.id}</code></p>
        </div>

        {/* Role-Specific Panels */}
        {user.role === 'admin' && <AdminPanel />}
        {user.role === 'doctor' && <DoctorPanel doctorId={user.id} />}
        {user.role === 'patient' && (
          <div style={{ marginTop: '2rem', padding: '1.5rem', border: '1px solid #e2e8f0', borderRadius: '8px', backgroundColor: '#f8fafc' }}>
            <h2 style={{ margin: '0 0 0.5rem 0', color: '#1e293b' }}>Patient Dashboard</h2>
            <p style={{ margin: 0, color: '#64748b' }}>Welcome to the patient panel! Hospital and appointment booking features are coming soon.</p>
          </div>
        )}

        <button
          className="submit-btn"
          style={{ backgroundColor: '#dc2626', marginTop: '2rem' }}
          onClick={handleLogout}
          disabled={loading}
        >
          {loading ? 'Logging out...' : 'Log Out'}
        </button>
      </div>
    );
  }

  // Render Login / Signup Form
  return (
    <div className="container">
      <h1>MediLink Auth Test UI</h1>
      <p className="subtitle">Throwaway Verification Tool</p>

      <div className="tab-buttons">
        <button
          className={`tab-btn ${activeTab === 'login' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('login');
            setError(null);
            setMessage(null);
          }}
        >
          Login
        </button>
        <button
          className={`tab-btn ${activeTab === 'signup' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('signup');
            setError(null);
            setMessage(null);
          }}
        >
          Sign Up (Patient)
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {message && <div className="success-banner">{message}</div>}

      {activeTab === 'login' ? (
        <form onSubmit={handleLogin}>
          <div className="form-group">
            <label htmlFor="email">Email Address</label>
            <input
              id="email"
              type="email"
              placeholder="e.g. test.patient@medilink.dev"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              placeholder="Enter password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="submit-btn" disabled={loading}>
            {loading ? 'Authenticating...' : 'Log In'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleSignup}>
          <div className="form-group">
            <label htmlFor="name">Full Name</label>
            <input
              id="name"
              type="text"
              placeholder="John Doe"
              value={signupName}
              onChange={(e) => setSignupName(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="signup-email">Email Address</label>
            <input
              id="signup-email"
              type="email"
              placeholder="patient@example.com"
              value={signupEmail}
              onChange={(e) => setSignupEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="signup-password">Password</label>
            <input
              id="signup-password"
              type="password"
              placeholder="Min 8 chars, 1 upper, 1 lower, 1 digit"
              value={signupPassword}
              onChange={(e) => setSignupPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="submit-btn" disabled={loading}>
            {loading ? 'Creating account...' : 'Register as Patient'}
          </button>
        </form>
      )}
    </div>
  );
}
