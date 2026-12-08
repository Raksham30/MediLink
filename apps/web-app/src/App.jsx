import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ReviewPromptProvider } from './context/ReviewPromptContext';
import ProtectedRoute from './components/ProtectedRoute';

import AuthPage from './pages/AuthPage';
import PublicDoctorProfile from './pages/PublicDoctorProfile';
import AdminDashboard from './pages/AdminDashboard';
import HospitalDetail from './pages/HospitalDetail';
import DoctorDashboard from './pages/DoctorDashboard';
import PatientDashboard from './pages/PatientDashboard';
import CheckoutPage from './pages/CheckoutPage';

function RootRedirect() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', color: 'var(--slate-500)' }}>
        Loading MediLink...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role === 'admin') return <Navigate to="/admin" replace />;
  if (user.role === 'doctor') return <Navigate to="/doctor" replace />;
  return <Navigate to="/patient" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ReviewPromptProvider>
          <Routes>
            {/* Public Auth & Doctor Profile Routes */}
            <Route path="/login" element={<AuthPage />} />
            <Route path="/doctors/:doctorId" element={<PublicDoctorProfile />} />

          {/* Admin Protected Routes */}
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/hospital/:hospitalId"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <HospitalDetail />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/hospitals/:hospitalId"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <HospitalDetail />
              </ProtectedRoute>
            }
          />

          {/* Doctor Protected Route */}
          <Route
            path="/doctor"
            element={
              <ProtectedRoute allowedRoles={['doctor']}>
                <DoctorDashboard />
              </ProtectedRoute>
            }
          />

          {/* Patient Protected Route */}
          <Route
            path="/patient"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <PatientDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/checkout"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <CheckoutPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/patient/checkout"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <CheckoutPage />
              </ProtectedRoute>
            }
          />

          {/* Root & Catch-all Redirect */}
          <Route path="/" element={<RootRedirect />} />
          <Route path="*" element={<RootRedirect />} />
          </Routes>
        </ReviewPromptProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}