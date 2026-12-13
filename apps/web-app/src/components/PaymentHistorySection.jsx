import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  Copy,
  CreditCard,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { formatINR } from '../utils/currency';

const STATUS_PILLS = ['All', 'Paid', 'Unsuccessful', 'Failed', 'Refunded'];
const PAYMENTS_PREVIEW_COUNT = 5;

function normalizeStatus(tx) {
  if (tx.refundStatus === 'processed' || tx.status === 'refunded') return 'Refunded';
  if (tx.status === 'captured') return 'Paid';
  if (tx.status === 'failed' || tx.status === 'expired') return 'Failed';
  return 'Unsuccessful';
}

function formatInvoiceCode(tx) {
  const dt = new Date(tx.paidAt || tx.createdAt || Date.now());
  const year = Number.isFinite(dt.getFullYear()) ? dt.getFullYear() : new Date().getFullYear();
  const suffix = String(tx.paymentId || tx.razorpayOrderId || '0000')
    .slice(-4)
    .toUpperCase();
  return `INV-${year}-${suffix}`;
}

function formatPaymentMethod(tx) {
  const raw = String(tx.method || tx.paymentMethod || '').toLowerCase();
  if (raw === 'upi') return 'UPI';
  if (raw === 'card') {
    return tx.cardLast4 ? `Card (•••• ${tx.cardLast4})` : 'Card';
  }
  if (raw === 'netbanking') return 'NetBanking';
  if (raw === 'wallet') return 'Wallet';
  return 'Razorpay';
}

export default function PaymentHistorySection({
  payments = [],
  loading = false,
  error = null,
  onRefresh,
  doctorMetaById = {},
  onBookAppointment,
  onRetryPayment,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [selectedTx, setSelectedTx] = useState(null);
  const [copiedId, setCopiedId] = useState(false);
  const [showAllPayments, setShowAllPayments] = useState(false);

  const summary = useMemo(() => {
    const currentYear = new Date().getFullYear();
    let totalPaidYtd = 0;
    let pendingDues = 0;
    let latestPaidDate = null;
    let firstPendingTx = null;

    for (const tx of payments) {
      const normalized = normalizeStatus(tx);
      const amount = Number(tx.amount) || 0;
      const dt = new Date(tx.paidAt || tx.createdAt || 0);

      if (normalized === 'Paid') {
        if (dt.getFullYear() === currentYear) {
          totalPaidYtd += amount;
        }
        if (!latestPaidDate || dt > latestPaidDate) {
          latestPaidDate = dt;
        }
      } else if (normalized === 'Unsuccessful') {
        pendingDues += amount;
        if (!firstPendingTx) firstPendingTx = tx;
      }
    }

    return {
      totalPaidYtd,
      pendingDues,
      latestPaidDate,
      firstPendingTx,
    };
  }, [payments]);

  const enrichedPayments = useMemo(() => {
    return payments.map((tx) => {
      const meta = doctorMetaById[tx.doctorId] || {};
      const doctorName = tx.doctorName || meta.doctorName || 'Dr. MediLink Specialist';
      const specialization = tx.specialization || meta.specialization || 'Consultation';
      const hospitalName = tx.hospitalName || meta.hospitalName || 'MediLink Hospital';
      const invoiceCode = formatInvoiceCode(tx);
      const statusLabel = normalizeStatus(tx);
      const methodLabel = formatPaymentMethod(tx);

      return {
        ...tx,
        _doctorName: doctorName,
        _specialization: specialization,
        _hospitalName: hospitalName,
        _invoiceCode: invoiceCode,
        _statusLabel: statusLabel,
        _methodLabel: methodLabel,
      };
    });
  }, [payments, doctorMetaById]);

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedPayments.filter((tx) => {
      if (statusFilter !== 'All' && tx._statusLabel !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        tx._doctorName.toLowerCase().includes(q) ||
        tx._hospitalName.toLowerCase().includes(q) ||
        tx._invoiceCode.toLowerCase().includes(q)
      );
    });
  }, [enrichedPayments, searchQuery, statusFilter]);

  const handleCopyGatewayId = async (gatewayId) => {
    if (!gatewayId) return;
    try {
      await navigator.clipboard.writeText(String(gatewayId));
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div className="card">
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          marginBottom: '1.25rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div
            className="stat-icon-wrapper"
            style={{ width: '40px', height: '40px', backgroundColor: 'var(--primary-50)', color: 'var(--primary-700)' }}
          >
            <CreditCard size={22} />
          </div>
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--slate-900)' }}>
              Billing &amp; Payment History
            </h2>
            <p style={{ fontSize: '0.8125rem', color: 'var(--slate-500)' }}>
              Consultation invoices, payment receipts, and refund tracking
            </p>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onRefresh}
          disabled={loading}
          style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* 3-Card Summary Header */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '1rem',
          marginBottom: '1.25rem',
        }}
      >
        <div
          style={{
            padding: '1rem 1.125rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--primary-200)',
            backgroundColor: 'var(--primary-50)',
          }}
        >
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--primary-800)', textTransform: 'uppercase' }}>
            Total Paid (YTD)
          </div>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--slate-900)', marginTop: '0.25rem' }}>
            {formatINR(summary.totalPaidYtd)}
          </div>
        </div>


        <div
          style={{
            padding: '1rem 1.125rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--slate-200)',
            backgroundColor: 'var(--slate-50)',
          }}
        >
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--slate-600)', textTransform: 'uppercase' }}>
            Recent Payment Date
          </div>
          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--slate-900)', marginTop: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Calendar size={15} style={{ color: 'var(--primary-600)' }} />
            <span>
              {summary.latestPaidDate
                ? summary.latestPaidDate.toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })
                : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Search & Status Filter Pills */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '340px' }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }}
          />
          <input
            type="text"
            className="form-input"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowAllPayments(false);
            }}
            placeholder="Search by doctor, hospital, or invoice #"
            aria-label="Search transactions"
            style={{ paddingLeft: '2.1rem', paddingTop: '0.45rem', paddingBottom: '0.45rem', fontSize: '0.85rem' }}
          />
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }} role="group" aria-label="Filter transactions by status">
          {STATUS_PILLS.map((pill) => {
            const active = statusFilter === pill;
            return (
              <button
                key={pill}
                type="button"
                onClick={() => {
                  setStatusFilter(pill);
                  setShowAllPayments(false);
                }}
                style={{
                  padding: '0.35rem 0.75rem',
                  borderRadius: '9999px',
                  border: active ? '1px solid var(--primary-600)' : '1px solid var(--slate-200)',
                  backgroundColor: active ? 'var(--primary-50)' : '#ffffff',
                  color: active ? 'var(--primary-700)' : 'var(--slate-600)',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {pill}
              </button>
            );
          })}
        </div>
      </div>

      {/* States & Table */}
      {loading ? (
        <p style={{ color: 'var(--slate-500)' }}>Loading payment transactions...</p>
      ) : error ? (
        <div className="alert alert-error" style={{ margin: 0 }}>
          <AlertCircle size={18} style={{ flexShrink: 0 }} />
          <div>{error}</div>
        </div>
      ) : filteredPayments.length === 0 ? (
        <div className="placeholder-box" style={{ minHeight: '160px' }}>
          <div className="placeholder-icon">
            <CreditCard size={24} />
          </div>
          <div className="placeholder-title">
            {payments.length === 0 ? 'No Payment Transactions Yet' : 'No Matching Transactions'}
          </div>
          <p className="placeholder-text">
            {payments.length === 0
              ? 'Your consultation payments and receipts will appear here once you book an appointment.'
              : 'Try clearing your search or selecting a different status filter.'}
          </p>
          {payments.length === 0 && onBookAppointment ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={onBookAppointment}>
              Book an Appointment
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('All');
              }}
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <>
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date &amp; Invoice #</th>
                <th>Service &amp; Provider</th>
                <th>Payment Method</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {(showAllPayments
                ? filteredPayments
                : filteredPayments.slice(0, PAYMENTS_PREVIEW_COUNT)
              ).map((tx) => {
                const statusBadgeClass =
                  tx._statusLabel === 'Paid'
                    ? 'status-confirmed'
                    : tx._statusLabel === 'Failed'
                    ? 'status-cancelled'
                    : tx._statusLabel === 'Refunded'
                    ? 'status-completed'
                    : 'status-pending';

                return (
                  <tr
                    key={tx.paymentId}
                    onClick={() => setSelectedTx(tx)}
                    style={{ cursor: 'pointer' }}
                    title="Click to view itemized receipt"
                  >
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--slate-800)' }}>
                        {new Date(tx.paidAt || tx.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--slate-500)', marginTop: '0.1rem' }}>
                        <span className="code-chip" style={{ fontSize: '0.72rem' }}>
                          {tx._invoiceCode}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--slate-900)' }}>
                        {tx._doctorName} &bull; {tx._specialization}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)', marginTop: '0.1rem' }}>
                        {tx._hospitalName}
                      </div>
                    </td>
                    <td>
                      <span
                        className="badge department"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                      >
                        <Wallet size={12} />
                        <span>{tx._methodLabel}</span>
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--slate-900)' }}>
                      {formatINR(tx.amount)}
                    </td>
                    <td>
                      <span className={`badge ${statusBadgeClass}`}>{tx._statusLabel}</span>
                    </td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      {tx._statusLabel === 'Paid' || tx._statusLabel === 'Refunded' ? (
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          style={{ padding: '0.22rem 0.6rem', fontSize: '0.75rem' }}
                          onClick={() => setSelectedTx(tx)}
                        >
                          <FileText size={13} />
                          <span>Receipt</span>
                        </button>
                      ) : (
                        <span style={{ color: 'var(--slate-400)', fontSize: '0.8rem' }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filteredPayments.length > PAYMENTS_PREVIEW_COUNT && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowAllPayments((prev) => !prev)}
            >
              {showAllPayments
                ? 'Show Less'
                : `Show More (${filteredPayments.length - PAYMENTS_PREVIEW_COUNT} more)`}
            </button>
          </div>
        )}
        </>
      )}

      {/* Itemized Receipt & Transaction Details Modal */}
      {selectedTx && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Transaction & Receipt Details">
          <div className="modal-card">
            <div className="modal-header">
              <div>
                <h3 className="modal-title" style={{ margin: 0 }}>
                  Transaction &amp; Receipt Details
                </h3>
                <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)', marginTop: '0.2rem' }}>
                  {selectedTx._invoiceCode} &bull; {selectedTx._statusLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-500)' }}
                aria-label="Close receipt modal"
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ background: 'var(--slate-50)', padding: '0.875rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--slate-200)' }}>
                <div style={{ fontWeight: 700, color: 'var(--slate-900)' }}>
                  {selectedTx._doctorName} &bull; {selectedTx._specialization}
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--slate-600)', marginTop: '0.2rem' }}>
                  {selectedTx._hospitalName}
                </div>
                {selectedTx.appointmentDate && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--slate-500)', marginTop: '0.25rem' }}>
                    Appointment: {new Date(selectedTx.appointmentDate).toLocaleString()}
                  </div>
                )}
              </div>

              <div style={{ border: '1px solid var(--slate-200)', borderRadius: 'var(--radius-md)', padding: '0.875rem', display: 'grid', gap: '0.45rem', fontSize: '0.875rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--slate-600)' }}>Consultation Fee</span>
                  <span style={{ fontWeight: 600 }}>{formatINR(selectedTx.amount)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--slate-600)' }}>Platform Fee</span>
                  <span>{formatINR(0)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--slate-600)' }}>Tax / GST</span>
                  <span>{formatINR(0)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--slate-600)' }}>Discount / Coverage</span>
                  <span>{formatINR(0)}</span>
                </div>
                <div style={{ borderTop: '1px solid var(--slate-200)', paddingTop: '0.5rem', marginTop: '0.25rem', display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: 'var(--slate-900)' }}>
                  <span>Total {selectedTx._statusLabel === 'Paid' ? 'Paid' : 'Amount'}</span>
                  <span>{formatINR(selectedTx.amount)}</span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.8125rem' }}>
                <span style={{ color: 'var(--slate-500)' }}>Gateway Transaction ID:</span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span className="code-chip">
                    {selectedTx.razorpayPaymentId || selectedTx.razorpayOrderId || selectedTx.paymentId}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '0.2rem 0.45rem', fontSize: '0.72rem' }}
                    onClick={() =>
                      handleCopyGatewayId(
                        selectedTx.razorpayPaymentId || selectedTx.razorpayOrderId || selectedTx.paymentId
                      )
                    }
                  >
                    {copiedId ? <Check size={12} style={{ color: 'var(--primary-600)' }} /> : <Copy size={12} />}
                    <span>{copiedId ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedTx(null)}>
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => window.print()}
              >
                <Printer size={14} />
                <span>Print / Download PDF Receipt</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
