import { useState } from 'react';
import AdminPanel from './components/AdminPanel';
import DoctorPanel from './components/DoctorPanel';
import PatientPanel from './components/PatientPanel';

const AUTH_API_URL = import.meta.env.VITE_AUTH_API_URL || 'http://localhost:5001';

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
        {user.role === 'admin' && <AdminPanel adminId={user.id} />}
        {user.role === 'doctor' && <DoctorPanel doctorId={user.id} />}
        {user.role === 'patient' && <PatientPanel />}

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