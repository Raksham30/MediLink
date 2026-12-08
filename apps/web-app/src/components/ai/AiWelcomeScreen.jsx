import React from 'react';
import { Bot, ShieldCheck, Sparkles } from 'lucide-react';
import { AI_STARTER_PROMPTS } from '../../utils/aiApi.js';

export default function AiWelcomeScreen({
  disclosureAccepted,
  onAcceptDisclosure,
  onSelectStarter,
}) {
  return (
    <div className="ai-welcome" data-testid="ai-welcome-screen">
      <div className="ai-welcome-avatar">
        <Bot size={30} aria-hidden="true" />
      </div>
      <h2 className="ai-welcome-title">Hello! I&apos;m MediLink AI</h2>
      <p className="ai-welcome-subtitle">
        Describe your symptoms or health question in English, Hindi, or Hinglish, and I&apos;ll help explain possible next steps and match you with the right specialist near you.
      </p>

      <div className="ai-disclosure-card" data-testid="ai-disclosure-gate">
        <div className="ai-disclosure-header">
          <ShieldCheck size={18} aria-hidden="true" />
          <strong>Before your first message</strong>
        </div>
        <p className="ai-disclosure-body">
          Messages you send here are processed by an external AI provider (Groq) to generate health navigation guidance. Please use <strong>fictional symptoms</strong> in this demo environment and avoid sharing sensitive personal identifiers.
        </p>
        <label className="ai-disclosure-checkbox">
          <input
            type="checkbox"
            checked={disclosureAccepted}
            onChange={(e) => onAcceptDisclosure(e.target.checked)}
          />
          <span>
            I understand that MediLink AI is an informational tool (not a doctor) and uses an external AI provider.
          </span>
        </label>
      </div>

      <div className="ai-starters-section">
        <div className="ai-starters-label">
          <Sparkles size={14} aria-hidden="true" />
          <span>Try a quick starter</span>
        </div>
        <div className="ai-starters-grid">
          {AI_STARTER_PROMPTS.map((starter) => (
            <button
              key={starter.id}
              type="button"
              className="ai-starter-btn"
              onClick={() => onSelectStarter(starter.prompt)}
              disabled={!disclosureAccepted}
            >
              {starter.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
