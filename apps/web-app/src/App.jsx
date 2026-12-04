import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import { PublicDoctorProfile } from './components/DoctorReviews';

import AuthPage from './pages/AuthPage';
import AdminDashboard from './pages/AdminDashboard';
import HospitalDetail from './pages/HospitalDetail';
import DoctorDashboard from './pages/DoctorDashboard';
import ConsultationWorkspace from './pages/ConsultationWorkspace';
import PatientDashboard from './pages/PatientDashboard';
import MedicalRecordsPage from './pages/MedicalRecordsPage';
import MedicalRecordDetailsPage from './pages/MedicalRecordDetailsPage';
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
        <Routes>
          {/* Public Auth Route */}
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

          {/* Doctor Protected Routes */}
          <Route
            path="/doctor"
            element={
              <ProtectedRoute allowedRoles={['doctor']}>
                <DoctorDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/doctor/appointments/:appointmentId/consultation"
            element={
              <ProtectedRoute allowedRoles={['doctor']}>
                <ConsultationWorkspace />
              </ProtectedRoute>
            }
          />

          {/* Patient Protected Routes */}
          <Route
            path="/patient"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <PatientDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/patient/medical-records"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <MedicalRecordsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/patient/medical-records/:consultationId"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <MedicalRecordDetailsPage />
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
      </BrowserRouter>
    </AuthProvider>
  );
}