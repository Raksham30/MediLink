import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ allowedRoles, children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh', color: 'var(--slate-500)' }}>
        <p>Loading application...</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    // Redirect to the correct role dashboard
    const roleRoutes = {
      admin: '/admin',
      doctor: '/doctor',
      patient: '/patient',
    };
    return <Navigate to={roleRoutes[user.role] || '/login'} replace />;
  }

  return children ? children : <Outlet />;
}
