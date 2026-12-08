import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileUp, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  REPORT_CATEGORIES,
  formatFileSize,
  uploadMedicalReport,
} from '../../utils/medicalReportsApi.js';

export default function UploadReportModal({
  isOpen = false,
  onClose,
  onUploaded,
  familyMembers = [],
  defaultPatientType = 'SELF',
  defaultDependentId = '',
}) {
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }
  const { accessToken } = authContext || {};
  const abortRef = useRef(null);

  const [file, setFile] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Blood Test');
  const [patientType, setPatientType] = useState(defaultPatientType);
  const [dependentId, setDependentId] = useState(defaultDependentId);
  const [reportDate, setReportDate] = useState('');
  const [hospitalName, setHospitalName] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [description, setDescription] = useState('');

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setFile(null);
    setTitle('');
    setCategory('Blood Test');
    setPatientType(defaultPatientType);
    setDependentId(defaultDependentId);
    setReportDate('');
    setHospitalName('');
    setDoctorName('');
    setDescription('');
    setProgress(0);
    setError(null);
  }, [isOpen, defaultPatientType, defaultDependentId]);

  if (!isOpen) return null;

  const handleFileSelect = (selected) => {
    if (!selected) return;
    setFile(selected);
    if (!title.trim()) {
      setTitle(selected.name.replace(/\.pdf$/i, ''));
    }
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (uploading) return;
    setError(null);

    if (!file) {
      setError('Please select a PDF file to upload.');
      return;
    }
    if (!title.trim()) {
      setError('Report title is required.');
      return;
    }
    if (patientType === 'DEPENDENT' && !dependentId) {
      setError('Please select which family member this report belongs to.');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setUploading(true);
    setProgress(0);

    try {
      const res = await uploadMedicalReport(
        {
          file,
          title: title.trim(),
          category,
          description: description.trim(),
          reportDate,
          hospitalName: hospitalName.trim(),
          doctorName: doctorName.trim(),
          patientType,
          dependentId: patientType === 'DEPENDENT' ? dependentId : null,
          onProgress: (pct) => setProgress(pct),
          signal: controller.signal,
        },
        { accessToken }
      );
      onUploaded?.(res.report);
      onClose?.();
    } catch (err) {
      if (err?.name === 'AbortError') {
        setError('Upload cancelled.');
      } else {
        setError(err?.message || 'Upload failed. Please try again.');
      }
    } finally {
      abortRef.current = null;
      setUploading(false);
    }
  };

  const modalNode = (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-report-title"
      onClick={() => !uploading && onClose?.()}
    >
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '560px' }}
      >
        <div className="modal-header">
          <h3 id="upload-report-title" className="modal-title">
            Upload Medical Report (PDF)
          </h3>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => !uploading && onClose?.()}
            disabled={uploading}
            aria-label="Close"
            style={{ border: 'none', background: 'transparent' }}
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {error && (
              <div className="alert alert-error" role="alert">
                {error}
              </div>
            )}

            {/* Drag and Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files?.[0]) {
                  handleFileSelect(e.dataTransfer.files[0]);
                }
              }}
              style={{
                border: `2px dashed ${dragOver ? 'var(--primary-600)' : 'var(--slate-300)'}`,
                background: dragOver ? 'var(--primary-50)' : 'var(--slate-50)',
                borderRadius: 'var(--radius-md)',
                padding: '1.25rem',
                textAlign: 'center',
              }}
            >
              <FileUp size={26} style={{ color: 'var(--primary-600)', marginBottom: '0.35rem' }} />
              <div style={{ fontWeight: 600, color: 'var(--slate-800)', fontSize: '0.9rem' }}>
                {file ? `${file.name} (${formatFileSize(file.size)})` : 'Drag & drop your PDF here'}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--slate-500)', margin: '0.25rem 0 0.6rem' }}>
                PDF only, up to 20 MB
              </div>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <span>Choose PDF File</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => handleFileSelect(e.target.files?.[0])}
                  style={{ display: 'none' }}
                  disabled={uploading}
                />
              </label>
            </div>

            {uploading && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '0.25rem' }}>
                  <span>Uploading...</span>
                  <span>{progress}%</span>
                </div>
                <progress value={progress} max={100} style={{ width: '100%', accentColor: '#059669' }} />
              </div>
            )}

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="rep-title">
                Title <span style={{ color: 'var(--danger-500)' }}>*</span>
              </label>
              <input
                id="rep-title"
                type="text"
                className="form-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Complete Blood Count (CBC)"
                disabled={uploading}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="rep-category">
                  Category
                </label>
                <select
                  id="rep-category"
                  className="form-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  disabled={uploading}
                >
                  {REPORT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="rep-date">
                  Report Date
                </label>
                <input
                  id="rep-date"
                  type="date"
                  className="form-input"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  disabled={uploading}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="rep-patient-type">
                  Associated Patient
                </label>
                <select
                  id="rep-patient-type"
                  className="form-select"
                  value={patientType}
                  onChange={(e) => setPatientType(e.target.value)}
                  disabled={uploading}
                >
                  <option value="SELF">Myself</option>
                  <option value="DEPENDENT">Family Member / Friend</option>
                </select>
              </div>

              {patientType === 'DEPENDENT' && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="rep-dependent">
                    Select Member <span style={{ color: 'var(--danger-500)' }}>*</span>
                  </label>
                  <select
                    id="rep-dependent"
                    className="form-select"
                    value={dependentId}
                    onChange={(e) => setDependentId(e.target.value)}
                    disabled={uploading}
                    required
                  >
                    <option value="">-- Choose member --</option>
                    {familyMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({m.relationship})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <input
                type="text"
                className="form-input"
                placeholder="Hospital / Lab Name (optional)"
                value={hospitalName}
                onChange={(e) => setHospitalName(e.target.value)}
                disabled={uploading}
              />
              <input
                type="text"
                className="form-input"
                placeholder="Doctor Name (optional)"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                disabled={uploading}
              />
            </div>

            <textarea
              className="form-input"
              rows={2}
              placeholder="Optional description or notes..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={uploading}
            />
          </div>

          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            {uploading ? (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => abortRef.current?.abort()}
              >
                Cancel Upload
              </button>
            ) : (
              <>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  {error ? 'Retry Upload' : 'Upload Report'}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
