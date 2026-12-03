import React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Activity, LogOut, User as UserIcon, FileText, Calendar } from 'lucide-react';
import NotificationBell from './NotificationBell';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  if (!user) return null;

  const roleCapitalized = user.role ? user.role.charAt(0).toUpperCase() + user.role.slice(1) : '';

  const getDashboardRoute = () => {
    switch (user.role) {
      case 'admin':
        return '/admin';
      case 'doctor':
        return '/doctor';
      case 'patient':
        return '/patient';
      default:
        return '/login';
    }
  };

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to={getDashboardRoute()} className="brand-logo">
          <div className="brand-icon">
            <Activity size={20} strokeWidth={2.5} />
          </div>
          <span>MediLink</span>
        </Link>

        <div className="nav-user-section" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          {user.role === 'patient' && (
            <>
              <Link
                to="/patient"
                className={`btn btn-sm ${location.pathname === '/patient' ? 'btn-outline-primary' : 'btn-secondary'}`}
              >
                <Calendar size={14} />
                <span>Book &amp; Visits</span>
              </Link>
              <Link
                to="/patient/medical-records"
                className={`btn btn-sm ${location.pathname.startsWith('/patient/medical-records') ? 'btn-outline-primary' : 'btn-secondary'}`}
              >
                <FileText size={14} />
                <span>My Medical Records</span>
              </Link>
            </>
          )}
          {user.role === 'doctor' && (
            <Link
              to="/doctor"
              className={`btn btn-sm ${location.pathname === '/doctor' ? 'btn-outline-primary' : 'btn-secondary'}`}
            >
              <Calendar size={14} />
              <span>Appointments</span>
            </Link>
          )}
          <NotificationBell />

          <div className="user-profile-tag">
            <UserIcon size={16} className="text-slate-500" />
            <span className="user-profile-name">{user.name}</span>
            <span className={`badge ${user.role}`}>{roleCapitalized}</span>
          </div>

          <button
            onClick={handleLogout}
            className="btn btn-secondary btn-sm"
            title="Sign out of MediLink"
          >
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
