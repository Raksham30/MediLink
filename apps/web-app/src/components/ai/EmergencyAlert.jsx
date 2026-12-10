import React from 'react';
import { AlertTriangle, PhoneCall } from 'lucide-react';

export default function EmergencyAlert({ warningSigns = [], nextSteps = [] }) {
  return (
    <div
      className="ai-emergency-alert"
      role="alert"
      aria-live="assertive"
      data-testid="ai-emergency-alert"
    >
      <div className="ai-emergency-header">
        <div className="ai-emergency-icon">
          <AlertTriangle size={22} aria-hidden="true" />
        </div>
        <div>
          <h3 className="ai-emergency-title">Immediate Emergency Guidance</h3>
          <p className="ai-emergency-subtitle">
            Please seek urgent in-person medical care right away. Do not wait for a routine appointment.
          </p>
        </div>
      </div>

      <div className="ai-emergency-call-box">
        <PhoneCall size={18} aria-hidden="true" />
        <span>
          <strong>India Emergency:</strong> Call <strong>112</strong> or go to the nearest hospital emergency department immediately.
        </span>
      </div>

      {Array.isArray(warningSigns) && warningSigns.length > 0 && (
        <div className="ai-emergency-section">
          <h4>Warning Signs</h4>
          <ul>
            {warningSigns.map((sign, idx) => (
              <li key={idx}>{sign}</li>
            ))}
          </ul>
        </div>
      )}

      {Array.isArray(nextSteps) && nextSteps.length > 0 && (
        <div className="ai-emergency-section">
          <h4>What To Do Now</h4>
          <ul>
            {nextSteps.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
