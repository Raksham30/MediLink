import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { fetchReportBlobUrl, formatFileSize } from '../../utils/medicalReportsApi.js';

export default function PdfReportViewer({
  isOpen = false,
  onClose,
  report = null,
  appointmentId = null,
}) {
  let authContext = null;
  try {
    authContext = useAuth();
  } catch {
    authContext = null;
  }
  const { accessToken, refreshAccessToken } = authContext || {};
  const [blobUrl, setBlobUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [zoom, setZoom] = useState(100);
  const [page, setPage] = useState(1);

  const totalPages = report?.storage?.pageCount || 1;

  useEffect(() => {
    if (!isOpen || !report?.id || !accessToken) return undefined;
    let active = true;
    let createdUrl = null;

    setLoading(true);
    setError(null);
    setZoom(100);
    setPage(1);

    fetchReportBlobUrl(
      report.id,
      { mode: 'preview', appointmentId },
      { accessToken, refreshAccessToken }
    )
      .then(({ blobUrl: url }) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Unable to load PDF preview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [isOpen, report?.id, appointmentId, accessToken]);

  if (!isOpen || !report) return null;

  const handleDownload = async () => {
    try {
      const { blobUrl: dlUrl } = await fetchReportBlobUrl(
        report.id,
        { mode: 'download', appointmentId },
        { accessToken, refreshAccessToken }
      );
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = report.storage?.originalFileName || `${report.title || 'report'}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
    } catch (err) {
      setError(err?.message || 'Download failed.');
    }
  };

  const modalNode = (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-viewer-title"
      onClick={() => onClose?.()}
    >
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '860px', width: '95vw', maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}
      >
        <div className="modal-header" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h3 id="pdf-viewer-title" className="modal-title" style={{ marginBottom: '0.2rem' }}>
              {report.title}
            </h3>
            <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)' }}>
              {report.category} • {formatFileSize(report.storage?.fileSize)}
              {report.reportDate
                ? ` • Report Date: ${new Date(report.reportDate).toLocaleDateString()}`
                : ''}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              aria-label="Previous page"
            >
              <ChevronLeft size={15} />
            </button>
            <span style={{ fontSize: '0.8rem', color: 'var(--slate-700)', fontWeight: 600 }}>
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              aria-label="Next page"
            >
              <ChevronRight size={15} />
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setZoom((z) => Math.max(75, z - 25))}
              aria-label="Zoom out"
            >
              <ZoomOut size={15} />
            </button>
            <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{zoom}%</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setZoom((z) => Math.min(175, z + 25))}
              aria-label="Zoom in"
            >
              <ZoomIn size={15} />
            </button>

            <button type="button" className="btn btn-primary btn-sm" onClick={handleDownload}>
              <Download size={15} />
              <span>Download</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onClose?.()}
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ flex: 1, minHeight: '420px', overflow: 'auto', background: 'var(--slate-100)', padding: '0.75rem' }}>
          {loading && (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--slate-600)' }}>
              Loading secure PDF preview...
            </div>
          )}
          {!loading && error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          {!loading && !error && blobUrl && (
            <iframe
              title={report.title}
              src={`${blobUrl}#page=${page}&zoom=${zoom}`}
              style={{
                width: `${zoom}%`,
                minWidth: '100%',
                height: '62vh',
                border: '1px solid var(--slate-200)',
                borderRadius: '8px',
                background: '#ffffff',
              }}
            />
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
