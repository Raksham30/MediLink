import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation as useRouterLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LocationProvider } from './context/LocationContext';
import { ReviewPromptProvider } from './context/ReviewPromptContext';
import ProtectedRoute from './components/ProtectedRoute';

import AuthPage from './pages/AuthPage';
import OtpVerificationPage from './pages/OtpVerificationPage';
import PublicDoctorProfile from './pages/PublicDoctorProfile';
import AdminDashboard from './pages/AdminDashboard';
import HospitalDetail from './pages/HospitalDetail';
import DoctorDashboard from './pages/DoctorDashboard';
import DoctorProfilePage from './pages/DoctorProfilePage';
import ConsultationWorkspacePage from './pages/ConsultationWorkspacePage';
import PatientDashboard from './pages/PatientDashboard';
import PatientProfilePage from './pages/PatientProfilePage';
import FamilyMembersPage from './pages/FamilyMembersPage';
import MedicalRecordsPage from './pages/MedicalRecordsPage';
import FamilyMemberRecordsPage from './pages/FamilyMemberRecordsPage';
import MedicalReportsPage from './pages/MedicalReportsPage';
import CheckoutPage from './pages/CheckoutPage';
import AiAssistantPage from './pages/AiAssistantPage';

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

function ScrollToTop() {
  const { pathname } = useRouterLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <LocationProvider>
        <BrowserRouter>
          <ScrollToTop />
          <ReviewPromptProvider>
            <Routes>
            {/* Public Auth & Doctor Profile Routes */}
            <Route path="/login" element={<AuthPage />} />
            <Route path="/verify-otp" element={<OtpVerificationPage />} />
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
            path="/doctor/profile"
            element={
              <ProtectedRoute allowedRoles={['doctor']}>
                <DoctorProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/doctor/appointments/:appointmentId/consultation"
            element={
              <ProtectedRoute allowedRoles={['doctor']}>
                <ConsultationWorkspacePage />
              </ProtectedRoute>
            }
          />

          {/* Patient Protected Route */}
          <Route
            path="/ai-assistant"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <AiAssistantPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/book-appointment"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <PatientDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/patient"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <PatientDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/patient/profile"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <PatientProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/patient/family-members"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <FamilyMembersPage />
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
            path="/patient/medical-records/family/:dependentId"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <FamilyMemberRecordsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/patient/medical-records/reports"
            element={
              <ProtectedRoute allowedRoles={['patient']}>
                <MedicalReportsPage />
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
      </LocationProvider>
    </AuthProvider>
  );
}