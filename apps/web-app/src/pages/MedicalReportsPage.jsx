import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  Edit3,
  Eye,
  FileText,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import Navbar from '../components/Navbar.jsx';
import UploadReportModal from '../components/medical/UploadReportModal.jsx';
import PdfReportViewer from '../components/medical/PdfReportViewer.jsx';
import ManageSharingModal from '../components/medical/ManageSharingModal.jsx';
import {
  REPORT_CATEGORIES,
  deleteMedicalReport,
  fetchReportBlobUrl,
  formatFileSize,
  listMedicalReports,
  updateMedicalReport,
} from '../utils/medicalReportsApi.js';
import { listFamilyMembers } from '../utils/familyMembersApi.js';

export default function MedicalReportsPage() {
  const { user, accessToken, refreshAccessToken } = useAuth();
  const [searchParams] = useSearchParams();

  const initialDependentParam = searchParams.get('dependentId') || '';

  const [reports, setReports] = useState([]);
  const [summary, setSummary] = useState({
    totalCount: 0,
    totalSizeBytes: 0,
    maxStorageBytes: 200 * 1024 * 1024,
  });
  const [familyMembers, setFamilyMembers] = useState([]);

  const [patientFilter, setPatientFilter] = useState(
    initialDependentParam ? 'DEPENDENT' : ''
  );
  const [dependentFilter, setDependentFilter] = useState(initialDependentParam);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState('newest');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [viewerReport, setViewerReport] = useState(null);
  const [sharingReport, setSharingReport] = useState(null);
  const [editingReport, setEditingReport] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('Other');
  const [editDesc, setEditDesc] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const [deletingReport, setDeletingReport] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadData = useCallback(async () => {
    if (!accessToken || !user?.id) return;
    setLoading(true);
    setError(null);
    try {
      const [reportsRes, membersRes] = await Promise.all([
        listMedicalReports(
          {
            patientType: patientFilter || undefined,
            dependentId: dependentFilter || undefined,
            category: categoryFilter || undefined,
            q: searchQuery.trim() || undefined,
            from: fromDate || undefined,
            to: toDate || undefined,
            sort: sortBy,
          },
          { accessToken, refreshAccessToken }
        ),
        listFamilyMembers(
          { status: 'ALL' },
          { accessToken, refreshAccessToken }
        ).catch(() => ({ familyMembers: [] })),
      ]);

      setReports(reportsRes?.reports || []);
      if (reportsRes?.summary) setSummary(reportsRes.summary);
      setFamilyMembers(membersRes?.familyMembers || []);
    } catch (err) {
      setError(err?.message || 'Unable to load medical reports.');
    } finally {
      setLoading(false);
    }
  }, [
    accessToken,
    refreshAccessToken,
    user?.id,
    patientFilter,
    dependentFilter,
    categoryFilter,
    searchQuery,
    fromDate,
    toDate,
    sortBy,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const memberMap = {};
  for (const m of familyMembers) {
    memberMap[m.id] = m;
  }

  const getPatientLabel = (report) => {
    if (report.patientType !== 'DEPENDENT') return 'Myself';
    const member = memberMap[report.dependentId];
    return member ? `${member.fullName} (${member.relationship})` : 'Family Member';
  };

  const handleDownload = async (report) => {
    try {
      const { blobUrl } = await fetchReportBlobUrl(
        report.id,
        { mode: 'download' },
        { accessToken, refreshAccessToken }
      );
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = report.storage?.originalFileName || `${report.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (err) {
      setError(err?.message || 'Download failed.');
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingReport || editBusy) return;
    setEditBusy(true);
    try {
      await updateMedicalReport(
        editingReport.id,
        {
          title: editTitle.trim(),
          category: editCategory,
          description: editDesc.trim(),
        },
        { accessToken, refreshAccessToken }
      );
      setEditingReport(null);
      setToast('Report details updated.');
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to update report.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingReport || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await deleteMedicalReport(deletingReport.id, {
        accessToken,
        refreshAccessToken,
      });
      setDeletingReport(null);
      setToast('Report deleted and any active sharing revoked.');
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to delete report.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="app-layout">
      <Navbar />

      <main className="main-content">
        <div style={{ marginBottom: '1rem' }}>
          <Link
            to="/patient"
            className="btn btn-secondary btn-sm"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
              textDecoration: 'none',
            }}
          >
            <ArrowLeft size={16} />
            <span>Back to Patient Dashboard</span>
          </Link>
        </div>

        <div className="page-header">
          <div>
            <h1 className="page-title">Medical Reports</h1>
            <p className="page-subtitle">
              Private PDF reports for yourself and saved Friends &amp; Family profiles.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setUploadOpen(true)}
          >
            <Plus size={18} />
            <span>Upload PDF Report</span>
          </button>
        </div>

        <div className="stats-grid" style={{ marginBottom: '1.25rem' }}>
          <div className="stat-card">
            <div className="stat-info">
              <div className="stat-value">{summary.totalCount}</div>
              <div className="stat-label">Stored Reports</div>
            </div>
            <div className="stat-icon-wrapper">
              <FileText size={22} />
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-info">
              <div className="stat-value">
                {formatFileSize(summary.totalSizeBytes)}
              </div>
              <div className="stat-label">
                Used of {formatFileSize(summary.maxStorageBytes)}
              </div>
            </div>
          </div>
        </div>

        {toast && (
          <div className="alert alert-success" style={{ marginBottom: '1rem' }} role="status">
            {toast}
          </div>
        )}
        {error && (
          <div className="alert alert-error" style={{ marginBottom: '1rem' }} role="alert">
            {error}
          </div>
        )}

        {/* Filters */}
        <div className="card" style={{ marginBottom: '1.25rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem' }}>
            <div style={{ position: 'relative' }}>
              <Search size={15} style={{ position: 'absolute', left: '0.7rem', top: '0.72rem', color: 'var(--slate-400)' }} />
              <input
                type="text"
                className="form-input"
                style={{ paddingLeft: '2.1rem' }}
                placeholder="Search reports..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <select
              className="form-select"
              value={patientFilter}
              onChange={(e) => {
                setPatientFilter(e.target.value);
                if (e.target.value !== 'DEPENDENT') setDependentFilter('');
              }}
            >
              <option value="">All Patients</option>
              <option value="SELF">Myself</option>
              <option value="DEPENDENT">Friends &amp; Family</option>
            </select>

            {patientFilter === 'DEPENDENT' && (
              <select
                className="form-select"
                value={dependentFilter}
                onChange={(e) => setDependentFilter(e.target.value)}
              >
                <option value="">All Family Members</option>
                {familyMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} ({m.relationship})
                  </option>
                ))}
              </select>
            )}

            <select
              className="form-select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">All Categories</option>
              {REPORT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <input
              type="date"
              className="form-input"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="From date"
            />
            <input
              type="date"
              className="form-input"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="To date"
            />

            <select
              className="form-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="reportDate">Report Date</option>
              <option value="title">Title (A–Z)</option>
              <option value="size">Largest Size</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="card" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--slate-500)' }}>
            Loading medical reports...
          </div>
        ) : reports.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: '2.5rem' }}>
            <h3 style={{ color: 'var(--slate-900)', marginBottom: '0.35rem' }}>
              No medical reports found
            </h3>
            <p style={{ color: 'var(--slate-500)', marginBottom: '1rem' }}>
              Upload a private PDF report to store it securely and share it selectively during booking.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}>
              <Plus size={16} />
              <span>Upload PDF Report</span>
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {reports.map((rep) => (
              <div key={rep.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: '240px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--slate-900)' }}>
                      {rep.title}
                    </h3>
                    <span className="badge department">{rep.category}</span>
                    <span className="badge patient">{getPatientLabel(rep)}</span>
                    {rep.activeShareCount > 0 ? (
                      <span className="badge status-confirmed">
                        Shared ({rep.activeShareCount})
                      </span>
                    ) : (
                      <span className="badge status-pending">Private</span>
                    )}
                  </div>

                  {rep.description && (
                    <p style={{ color: 'var(--slate-600)', fontSize: '0.875rem', margin: '0.45rem 0 0' }}>
                      {rep.description}
                    </p>
                  )}

                  <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)', marginTop: '0.45rem', display: 'flex', gap: '0.85rem', flexWrap: 'wrap' }}>
                    <span>Size: {formatFileSize(rep.storage?.fileSize)}</span>
                    <span>Uploaded: {new Date(rep.createdAt).toLocaleDateString()}</span>
                    {rep.reportDate && (
                      <span>Report Date: {new Date(rep.reportDate).toLocaleDateString()}</span>
                    )}
                    {rep.hospitalName && <span>Hospital: {rep.hospitalName}</span>}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setViewerReport(rep)}
                  >
                    <Eye size={14} />
                    <span>View</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleDownload(rep)}
                  >
                    <Download size={14} />
                    <span>Download</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setEditingReport(rep);
                      setEditTitle(rep.title);
                      setEditCategory(rep.category);
                      setEditDesc(rep.description || '');
                    }}
                  >
                    <Edit3 size={14} />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm"
                    onClick={() => setSharingReport(rep)}
                  >
                    <Share2 size={14} />
                    <span>Manage Sharing</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setDeletingReport(rep)}
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <UploadReportModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => {
          setToast('Medical report uploaded.');
          loadData();
        }}
        familyMembers={familyMembers.filter((m) => m.status === 'ACTIVE')}
        defaultPatientType={initialDependentParam ? 'DEPENDENT' : 'SELF'}
        defaultDependentId={initialDependentParam}
      />

      <PdfReportViewer
        isOpen={Boolean(viewerReport)}
        onClose={() => setViewerReport(null)}
        report={viewerReport}
      />

      <ManageSharingModal
        isOpen={Boolean(sharingReport)}
        onClose={() => setSharingReport(null)}
        report={sharingReport}
        onChanged={loadData}
      />

      {editingReport && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: '460px' }}>
            <div className="modal-header">
              <h3 className="modal-title">Edit Report Metadata</h3>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <input
                  type="text"
                  className="form-input"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                />
                <select
                  className="form-select"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                >
                  {REPORT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <textarea
                  className="form-input"
                  rows={3}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  placeholder="Description"
                />
              </div>
              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingReport(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={editBusy}>
                  {editBusy ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingReport && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: '440px' }}>
            <div className="modal-header">
              <h3 className="modal-title">Delete Medical Report?</h3>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--slate-700)', lineHeight: 1.5 }}>
                Delete <strong>{deletingReport.title}</strong>? Any active doctor shares for this
                report will be immediately revoked.
              </p>
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button type="button" className="btn btn-secondary" disabled={deleteBusy} onClick={() => setDeletingReport(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger" disabled={deleteBusy} onClick={handleConfirmDelete}>
                {deleteBusy ? 'Deleting...' : 'Delete Report'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
