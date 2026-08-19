import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import AddHospitalModal from '../components/AddHospitalModal';
import {
  Building2,
  Users,
  Layers,
  Calendar,
  Plus,
  ArrowRight,
  MapPin,
  AlertCircle,
  Stethoscope,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  CartesianGrid,
} from 'recharts';

const HOSPITAL_API_URL = import.meta.env.VITE_HOSPITAL_API_URL || 'http://localhost:5002';

const CHART_COLORS = ['#059669', '#10b981', '#34d399', '#0d9488', '#14b8a6', '#0284c7', '#6366f1'];

export default function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAddHospitalOpen, setIsAddHospitalOpen] = useState(false);

  const fetchHospitals = async () => {
    try {
      setLoading(true);
      setError(null);

      const url = `${HOSPITAL_API_URL}/api/hospitals/by-admin/${user.id}`;
      const res = await fetch(url);

      let data;
      try {
        data = await res.json();
      } catch (parseErr) {
        throw new Error('Hospital service returned an unreadable response.');
      }

      if (!res.ok) {
        // Distinguish auth/permission errors from generic backend errors
        if (res.status === 401 || res.status === 403) {
          throw new Error('You are not authorized to view this admin data. Please sign in again.');
        }
        throw new Error(data.message || `Hospital service error (HTTP ${res.status})`);
      }

      // A successful response with an empty array is a legitimate state
      // (this admin genuinely has no hospitals yet) — not an error.
      setHospitals(data.data || []);
    } catch (err) {
      // fetch() throws a TypeError for network-level failures (service down,
      // CORS, DNS, offline) — surface that distinctly from a backend error.
      if (err instanceof TypeError) {
        setError('Could not reach the Hospital service. Please check your connection or try again shortly.');
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.id) {
      fetchHospitals();
    }
  }, [user?.id]);

  // Aggregate Metrics
  const totalHospitals = hospitals.length;
  const totalDoctors = hospitals.reduce(
    (acc, h) => acc + (h.doctors ? h.doctors.length : 0),
    0
  );

  // Departments set
  const allDepartments = new Set();
  hospitals.forEach((h) => {
    (h.departments || []).forEach((d) => allDepartments.add(d));
  });
  const totalDepartments = allDepartments.size;

  // Aggregate Doctors by Specialization/Department across all hospitals
  const specMap = {};
  hospitals.forEach((h) => {
    (h.doctors || []).forEach((d) => {
      const spec = d.specialization || 'General Medicine';
      specMap[spec] = (specMap[spec] || 0) + 1;
    });
  });

  const chartData = Object.entries(specMap).map(([name, count]) => ({
    name,
    doctors: count,
  }));

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div className="page-header">
          <div>
            <h1 className="page-title">Admin Dashboard</h1>
            <p className="page-subtitle">
              Overview & facility management for your affiliated medical centers
            </p>
          </div>

          <button
            onClick={() => setIsAddHospitalOpen(true)}
            className="btn btn-primary"
          >
            <Plus size={18} />
            <span>Add Hospital</span>
          </button>
        </div>

        {error && (
          <div className="alert alert-error">
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Error:</strong> {error}
            </div>
          </div>
        )}

        {/* Aggregate KPI Stats */}
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{totalHospitals}</span>
              <span className="stat-label">Managed Hospitals</span>
            </div>
            <div className="stat-icon-wrapper">
              <Building2 size={24} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{totalDoctors}</span>
              <span className="stat-label">Total Assigned Doctors</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--info-50)', color: 'var(--info-700)' }}>
              <Users size={24} />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-info">
              <span className="stat-value">{totalDepartments}</span>
              <span className="stat-label">Active Departments</span>
            </div>
            <div className="stat-icon-wrapper" style={{ backgroundColor: 'var(--warning-50)', color: 'var(--warning-700)' }}>
              <Layers size={24} />
            </div>
          </div>
        </div>

        {/* Analytics Section */}
        <div className="analytics-grid">
          {/* Chart Card */}
          <div className="chart-card">
            <div className="chart-card-header">
              <h3 className="chart-card-title">Doctor Specialization Distribution</h3>
              <p className="chart-card-subtitle">
                Aggregate doctor count by department across all owned facilities
              </p>
            </div>

            <div className="chart-wrapper">
              {chartData.length === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--slate-400)', fontSize: '0.875rem' }}>
                  No doctors assigned yet to generate distribution.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      interval={0}
                      angle={-15}
                      textAnchor="end"
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#64748b', fontSize: 12 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#e2e8f0',
                        borderRadius: '8px',
                        boxShadow: '0 4px 6px rgba(0,0,0,0.08)',
                      }}
                      formatter={(value) => [`${value} doctor(s)`, 'Staff Count']}
                    />
                    <Bar dataKey="doctors" radius={[6, 6, 0, 0]}>
                      {chartData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={CHART_COLORS[index % CHART_COLORS.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Appointment Placeholder Card */}
          <div className="chart-card">
            <div className="chart-card-header">
              <h3 className="chart-card-title">Appointments & Booking Analytics</h3>
              <p className="chart-card-subtitle">Cross-facility appointment metrics</p>
            </div>

            <div className="placeholder-box">
              <div className="placeholder-icon">
                <Calendar size={24} />
              </div>
              <div className="placeholder-title">No Booking Data Available</div>
              <p className="placeholder-text">
                Appointment analytics will appear here once patient bookings exist in the platform.
              </p>
            </div>
          </div>
        </div>

        {/* Hospital Facilities List */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
              Managed Facilities ({hospitals.length})
            </h2>
            <span style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
              Select a facility to view doctors and manage staff
            </span>
          </div>

          {loading ? (
            <div className="card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--slate-500)' }}>
              Loading facility data...
            </div>
          ) : hospitals.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
              <Building2 size={40} style={{ color: 'var(--slate-400)', margin: '0 auto 1rem' }} />
              <h3 style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--slate-700)', marginBottom: '0.5rem' }}>
                No Facilities Linked
              </h3>
              <p style={{ color: 'var(--slate-500)', fontSize: '0.875rem', maxWidth: '400px', margin: '0 auto 1.5rem' }}>
                You do not currently own any hospitals. Click the button below to request facility onboarding.
              </p>
              <button
                onClick={() => setIsAddHospitalOpen(true)}
                className="btn btn-primary btn-sm"
              >
                <Plus size={16} />
                <span>Add Hospital</span>
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(350px, 1fr))', gap: '1.25rem' }}>
              {hospitals.map((hospital) => (
                <div
                  key={hospital._id}
                  className="card card-clickable"
                  onClick={() => navigate(`/admin/hospital/${hospital._id}`)}
                  style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', marginBottom: '0.75rem' }}>
                      <h3 style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--slate-900)' }}>
                        {hospital.name}
                      </h3>
                      <span className="badge doctor" style={{ whiteSpace: 'nowrap' }}>
                        {hospital.doctors?.length || 0} Doctor{hospital.doctors?.length !== 1 ? 's' : ''}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--slate-500)', fontSize: '0.875rem', marginBottom: '1rem' }}>
                      <MapPin size={16} style={{ flexShrink: 0 }} />
                      <span>{hospital.address || 'Address not specified'}</span>
                    </div>

                    <div style={{ marginBottom: '1.25rem' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--slate-500)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.375rem' }}>
                        Departments
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                        {hospital.departments && hospital.departments.length > 0 ? (
                          hospital.departments.map((dept) => (
                            <span key={dept} className="badge department">
                              {dept}
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: '0.8125rem', color: 'var(--slate-400)' }}>
                            No departments listed
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div style={{
                    paddingTop: '0.875rem',
                    borderTop: '1px solid var(--slate-100)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    color: 'var(--primary-700)',
                    fontWeight: 600,
                    fontSize: '0.875rem',
                  }}>
                    <span>Manage Hospital Staff</span>
                    <ArrowRight size={16} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      <AddHospitalModal
        isOpen={isAddHospitalOpen}
        onClose={() => setIsAddHospitalOpen(false)}
      />
    </div>
  );
}
