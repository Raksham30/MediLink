import React from 'react';

export default function ProfileCompletenessCard({ completeness, title = 'Profile Completeness' }) {
  if (!completeness) return null;

  const pct = Math.min(100, Math.max(0, Number(completeness.percentage || 0)));
  const missing = Array.isArray(completeness.missingFields) ? completeness.missingFields : [];
  const barColor = pct === 100 ? '#059669' : pct >= 60 ? '#0d9488' : '#d97706';

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid var(--slate-200, #e2e8f0)',
        borderRadius: '14px',
        padding: '18px 20px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#0f172a' }}>{title}</h3>
          <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: '#64748b' }}>
            {completeness.completedCount || 0} of {completeness.totalCount || 0} items completed
          </p>
        </div>
        <span
          style={{
            fontWeight: 700,
            fontSize: '1.1rem',
            color: barColor,
            background: pct === 100 ? '#ecfdf5' : '#f0fdfa',
            padding: '4px 12px',
            borderRadius: '999px',
          }}
        >
          {pct}%
        </span>
      </div>

      <div
        style={{
          height: '8px',
          width: '100%',
          background: '#e2e8f0',
          borderRadius: '999px',
          overflow: 'hidden',
          marginBottom: missing.length > 0 ? '12px' : 0,
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            background: barColor,
            transition: 'width 0.3s ease',
          }}
        />
      </div>

      {missing.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {missing.map((item) => (
            <span
              key={item.key}
              style={{
                fontSize: '0.78rem',
                padding: '3px 10px',
                borderRadius: '999px',
                background: '#fffbeb',
                color: '#b45309',
                border: '1px solid #fde68a',
              }}
            >
              + {item.label}
            </span>
          ))}
        </div>
      ) : (
        <p style={{ margin: '8px 0 0', fontSize: '0.84rem', color: '#059669', fontWeight: 600 }}>
          All profile items are complete.
        </p>
      )}
    </div>
  );
}
