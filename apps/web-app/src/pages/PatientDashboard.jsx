import React from 'react';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import { User, Calendar, HeartPulse, Hospital, Clock } from 'lucide-react';

export default function PatientDashboard() {
  const { user } = useAuth();

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Patient Portal</h1>
            <p className="page-subtitle">
              Welcome back, {user?.name}. Your personal healthcare hub.
            </p>
          </div>
        </div>

        {/* Patient Profile Card */}
        <div className="card" style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--info-50)', color: 'var(--info-700)', width: '40px', height: '40px' }}>
              <User size={22} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                Account Information
              </h2>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                Registered MediLink Patient Profile
              </p>
            </div>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '1rem',
            backgroundColor: 'var(--slate-50)',
            padding: '1.25rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--slate-200)',
          }}>
            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                Full Name
              </span>
              <div style={{ fontWeight: 700, color: 'var(--slate-800)', marginTop: '0.2rem' }}>
                {user?.name}
              </div>
            </div>

            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                Email Address
              </span>
              <div style={{ fontWeight: 600, color: 'var(--slate-800)', marginTop: '0.2rem' }}>
                {user?.email}
              </div>
            </div>

            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                Patient ID
              </span>
              <div style={{ marginTop: '0.2rem' }}>
                <span className="code-chip">{user?.id}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Feature Coming Soon Card */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
            <div className="stat-icon-wrapper" style={{ width: '40px', height: '40px' }}>
              <HeartPulse size={22} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                Hospital Appointments & Records
              </h2>
              <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
                Search facilities, select specialists, and book appointments
              </p>
            </div>
          </div>

          <div className="placeholder-box" style={{ minHeight: '200px' }}>
            <div className="placeholder-icon">
              <Calendar size={24} />
            </div>
            <div className="placeholder-title">Appointment Booking Coming Soon</div>
            <p className="placeholder-text">
              Direct hospital appointment booking, specialist schedules, and prescription tracking will become available in the next release.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
