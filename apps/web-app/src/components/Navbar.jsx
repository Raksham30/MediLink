import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLocation } from '../context/LocationContext';
import { Activity, Bot, ChevronDown, LogOut, MapPin, User as UserIcon } from 'lucide-react';
import NotificationBell from './NotificationBell';
import LocationSelectorModal from './LocationSelectorModal';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  let locContext = null;
  try {
    locContext = useLocation();
  } catch {
    locContext = null;
  }

  const location = locContext?.location || { mode: 'UNSELECTED' };
  const locationLabel =
    location.mode === 'GPS'
      ? location.city || 'Current Location'
      : location.mode === 'CITY'
      ? location.city || 'Select Location'
      : location.mode === 'STATE'
      ? location.state || 'Select Location'
      : 'Select Location';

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
            <Link
              to="/ai-assistant"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '999px',
                border: '1px solid #99f6e4',
                background: '#ffffff',
                color: '#0f766e',
                fontSize: '0.82rem',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              <Bot size={14} aria-hidden="true" />
              <span>AI Health Assistant</span>
            </Link>
          )}
          {locContext && user.role === 'patient' && (
            <button
              type="button"
              onClick={locContext.openLocationModal}
              aria-label="Select location"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '999px',
                border: '1px solid #99f6e4',
                background: '#f0fdfa',
                color: '#0f766e',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <MapPin size={14} aria-hidden="true" />
              <span>{locationLabel}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          )}

          <NotificationBell />

          <div className="user-profile-tag">
            <UserIcon size={16} className="text-slate-500" />
            {user.role === 'patient' || user.role === 'doctor' ? (
              <Link
                to={user.role === 'patient' ? '/patient/profile' : '/doctor/profile'}
                className="user-profile-name"
                style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}
                title="View Profile"
              >
                {user.name}
              </Link>
            ) : (
              <span className="user-profile-name">{user.name}</span>
            )}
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
      {locContext && user.role === 'patient' && <LocationSelectorModal />}
    </header>
  );
}
