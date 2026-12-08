import React, { useEffect, useState } from 'react';
import { Eye, FileText } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  REPORT_SHARE_CONSENT_TEXT,
  formatFileSize,
  listFamilyMedicalReports,
  listMedicalReports,
} from '../../utils/medicalReportsApi.js';
import PdfReportViewer from './PdfReportViewer.jsx';

/**
 * Patient-isolated medical report selector for BookingModal.
 * - Sharing toggle is OFF by default.
 * - Lists ONLY reports belonging to the selected patient (SELF vs DEPENDENT).
 * - Changing the selected patient clears selection and resets consent.
 */
export default function MedicalReportSelector({
  patientType = 'SELF',
  dependentId = null,
  enabled = false,
  selectedReportIds = [],
  consentChecked = false,
  onChange,
  disabled = false,
}) {
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }
  const { accessToken, refreshAccessToken } = authContext || {};
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [previewReport, setPreviewReport] = useState(null);

  useEffect(() => {
    if (!enabled || !accessToken) {
      setReports([]);
      return undefined;
    }
    if (patientType === 'DEPENDENT' && !dependentId) {
      setReports([]);
      return undefined;
    }

    let active = true;
    setLoading(true);
    setError(null);

    const loader =
      patientType === 'DEPENDENT'
        ? listFamilyMedicalReports(dependentId, { accessToken, refreshAccessToken })
        : listMedicalReports(
            { patientType: 'SELF' },
            { accessToken, refreshAccessToken }
          );

    loader
      .then((data) => {
        if (active) setReports(data?.reports || []);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Unable to load medical reports.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [enabled, patientType, dependentId, accessToken]);

  const emit = (nextState) => {
    onChange?.({
      enabled,
      selectedReportIds,
      consentChecked,
      selectedReports: reports.filter((r) =>
        (nextState.selectedReportIds ?? selectedReportIds).includes(r.id)
      ),
      ...nextState,
    });
  };

  const toggleReport = (reportId) => {
    const exists = selectedReportIds.includes(reportId);
    const nextIds = exists
      ? selectedReportIds.filter((id) => id !== reportId)
      : [...selectedReportIds, reportId];
    emit({ selectedReportIds: nextIds });
  };

  const allSelected =
    reports.length > 0 && reports.every((r) => selectedReportIds.includes(r.id));

  return (
    <div
      style={{
        border: '1px solid var(--slate-200)',
        borderRadius: 'var(--radius-md)',
        padding: '0.85rem',
        background: 'var(--slate-50)',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.65rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <FileText size={16} style={{ color: 'var(--primary-600)' }} />
          <span style={{ fontWeight: 700, fontSize: '0.875rem', color: 'var(--slate-900)' }}>
            Share Medical Reports (Optional)
          </span>
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={enabled}
            disabled={disabled}
            onChange={(e) => {
              const nextEnabled = e.target.checked;
              emit({
                enabled: nextEnabled,
                selectedReportIds: nextEnabled ? selectedReportIds : [],
                consentChecked: nextEnabled ? consentChecked : false,
              });
            }}
          />
          <span>{enabled ? 'Enabled' : 'Off'}</span>
        </label>
      </div>

      {enabled && (
        <>
          {patientType === 'DEPENDENT' && !dependentId ? (
            <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)' }}>
              Select a family member above to view their reports.
            </div>
          ) : loading ? (
            <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)' }}>
              Loading reports for selected patient...
            </div>
          ) : error ? (
            <div className="alert alert-error" style={{ fontSize: '0.8rem' }}>
              {error}
            </div>
          ) : reports.length === 0 ? (
            <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)' }}>
              No medical reports found for this patient. You can continue without sharing.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button
                  type="button"
                  className="review-link"
                  style={{ fontSize: '0.78rem' }}
                  onClick={() =>
                    emit({
                      selectedReportIds: allSelected ? [] : reports.map((r) => r.id),
                    })
                  }
                >
                  {allSelected ? 'Deselect All' : 'Select All'}
                </button>
                <button
                  type="button"
                  className="review-link"
                  style={{ fontSize: '0.78rem', color: 'var(--slate-600)' }}
                  onClick={() =>
                    emit({
                      enabled: false,
                      selectedReportIds: [],
                      consentChecked: false,
                    })
                  }
                >
                  Continue without sharing
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '170px', overflowY: 'auto' }}>
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      background: '#ffffff',
                      border: '1px solid var(--slate-200)',
                      borderRadius: '8px',
                      padding: '0.45rem 0.6rem',
                    }}
                  >
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                        flex: 1,
                        minWidth: 0,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selectedReportIds.includes(rep.id)}
                        onChange={() => toggleReport(rep.id)}
                        disabled={disabled}
                      />
                      <span style={{ fontWeight: 600, color: 'var(--slate-800)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {rep.title}
                      </span>
                      <span style={{ color: 'var(--slate-400)', fontSize: '0.72rem' }}>
                        ({rep.category}, {formatFileSize(rep.storage?.fileSize)})
                      </span>
                    </label>

                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ padding: '0.2rem 0.45rem', fontSize: '0.72rem' }}
                      onClick={() => setPreviewReport(rep)}
                    >
                      <Eye size={12} />
                      <span>Preview</span>
                    </button>
                  </div>
                ))}
              </div>

              {selectedReportIds.length > 0 && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.45rem',
                    background: 'var(--primary-50)',
                    border: '1px solid var(--primary-200)',
                    borderRadius: '8px',
                    padding: '0.6rem',
                    fontSize: '0.78rem',
                    color: 'var(--primary-900)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => emit({ consentChecked: e.target.checked })}
                    disabled={disabled}
                    style={{ marginTop: '0.15rem' }}
                  />
                  <span>{REPORT_SHARE_CONSENT_TEXT}</span>
                </label>
              )}
            </>
          )}
        </>
      )}

      <PdfReportViewer
        isOpen={Boolean(previewReport)}
        onClose={() => setPreviewReport(null)}
        report={previewReport}
      />
    </div>
  );
}
