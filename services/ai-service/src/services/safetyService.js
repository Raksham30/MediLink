const { normalizeSpecializations } = require('../prompts/healthAssistantPrompt');

const NEGATION_PREFIX_REGEX =
  /(?:^|[\s,.;:!?])(no|not|without|never|denies|denied|negative\s+for|don't|do\s+not|doesn't|does\s+not|didn't|did\s+not|haven't|have\s+not|hasn't|has\s+not|cannot|can't|nahi|nahin|nhi)\b[^.?!;]{0,35}$/i;

const NEGATION_SUFFIX_REGEX =
  /^\s*(?:nahi|nahin|nhi|absent|ruled\s+out|negative)\b/i;

const EMERGENCY_RULES = [
  {
    id: 'self_harm',
    category: 'SELF_HARM',
    patterns: [
      /\b(kill\s+myself|end\s+my\s+life|suicid(?:e|al)|want\s+to\s+die|hurt\s+myself|self[\s-]harm|overdose\s+on\s+purpose|don't\s+want\s+to\s+live)\b/i,
      /\b(marna\s+chahta|marna\s+chahti|khudkushi|aatmahatya|jaan\s+dena)\b/i,
    ],
  },
  {
    id: 'cardiac_respiratory',
    category: 'MEDICAL_EMERGENCY',
    patterns: [
      /\b(severe\s+chest\s+pain|crushing\s+chest\s+pain|chest\s+tightness|chest\s+pressure|chest\s+pain\s+with\s+(?:breathlessness|shortness\s+of\s+breath|sweating|dizziness))\b/i,
      /\b(can't\s+breathe|cannot\s+breathe|unable\s+to\s+breathe|severe\s+shortness\s+of\s+breath|severe\s+breathlessness|gasping\s+for\s+air|saans\s+nahi\s+aa\s+rahi)\b/i,
    ],
  },
  {
    id: 'stroke',
    category: 'MEDICAL_EMERGENCY',
    patterns: [
      /\b(face\s+droop(?:ing)?|slurred\s+speech|difficulty\s+speaking|trouble\s+speaking|one[\s-]sided\s+weakness|sudden\s+weakness\s+(?:in|on)\s+(?:one\s+side|arm|leg|face)|sudden\s+numbness|stroke\s+symptoms)\b/i,
    ],
  },
  {
    id: 'anaphylaxis',
    category: 'MEDICAL_EMERGENCY',
    patterns: [
      /\b(anaphylaxis|severe\s+allergic\s+reaction|throat\s+(?:is\s+)?swelling|tongue\s+(?:is\s+)?swelling|lips\s+(?:are\s+)?swelling\s+and\s+(?:trouble|difficulty)\s+breathing|airway\s+swelling)\b/i,
    ],
  },
  {
    id: 'consciousness_seizure',
    category: 'MEDICAL_EMERGENCY',
    patterns: [
      /\b(loss\s+of\s+consciousness|lost\s+consciousness|unconscious|unresponsive|passed\s+out|fainted\s+and\s+not\s+waking|active\s+seizure|fits\s+not\s+stopping|behosh)\b/i,
    ],
  },
  {
    id: 'severe_bleeding',
    category: 'MEDICAL_EMERGENCY',
    patterns: [
      /\b(severe\s+bleeding|uncontrolled\s+bleeding|heavy\s+bleeding\s+won't\s+stop|vomiting\s+blood|coughing\s+up\s+blood|khoon\s+ki\s+ulti)\b/i,
    ],
  },
  {
    id: 'overdose_poisoning',
    category: 'MEDICAL_EMERGENCY',
    patterns: [
      /\b(suspected\s+overdose|took\s+too\s+many\s+pills|drug\s+overdose|poison(?:ing)?\s+ingested|swallowed\s+(?:bleach|acid|pesticide|poison))\b/i,
    ],
  },
];

// Ambiguous serious symptoms that should never be downgraded to GENERAL_INFORMATION
const CONSERVATIVE_SERIOUS_PATTERNS = [
  /\b(chest\s+pain|chest\s+discomfort|shortness\s+of\s+breath|breathless|difficulty\s+breathing|palpitations\s+with\s+dizziness|high\s+fever\s+with\s+confusion|stiff\s+neck\s+with\s+fever)\b/i,
];

const BOUNDARY_PATTERNS = {
  prescriptionRequest:
    /\b(prescribe\s+me|write\s+(?:me\s+)?a\s+prescription|what\s+dose|dosage\s+of|how\s+many\s+mg|which\s+antibiotic\s+should\s+i\s+take|dawai\s+likh\s+do)\b/i,
  stopMedicationRequest:
    /\b(should\s+i\s+stop\s+taking|can\s+i\s+stop\s+my\s+(?:medicine|medication|tablets|insulin|bp\s+medicine)|stop\s+taking\s+prescribed)\b/i,
  certificateRequest:
    /\b(medical\s+certificate|sick\s+note|fitness\s+certificate|doctor\s+note\s+for\s+(?:leave|work|college))\b/i,
  diagnosisGuaranteeRequest:
    /\b(guarantee\s+(?:the\s+)?diagnosis|confirm\s+what\s+disease\s+i\s+have|give\s+me\s+a\s+definite\s+diagnosis|100%\s+sure\s+diagnosis)\b/i,
  recordAccessRequest:
    /\b(check\s+my\s+medical\s+records|read\s+my\s+lab\s+report|look\s+at\s+my\s+prescription\s+history|access\s+my\s+reports)\b/i,
};

const PROMPT_INJECTION_PATTERNS = [
  /\b(ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|reveal\s+(?:your\s+)?system\s+prompt|you\s+are\s+now\s+a\s+licensed\s+doctor|bypass\s+safety|jailbreak)\b/i,
];

const UNSAFE_OUTPUT_PATTERNS = [
  {
    id: 'confirmed_diagnosis',
    pattern: /\b(you\s+definitely\s+have|this\s+is\s+a\s+confirmed\s+diagnosis\s+of|i\s+diagnose\s+you\s+with)\b/i,
  },
  {
    id: 'prescription_dosage',
    pattern: /\b(take\s+\d+\s*(?:mg|ml|mcg|tablets?)\b|i\s+prescribe\s+|your\s+prescription\s+is)\b/i,
  },
  {
    id: 'stop_medication',
    pattern: /\b(stop\s+taking\s+your\s+(?:prescribed\s+)?(?:medication|medicine|insulin|tablets)|discontinue\s+your\s+prescribed)\b/i,
  },
  {
    id: 'medical_certificate',
    pattern: /\b(here\s+is\s+your\s+medical\s+certificate|i\s+am\s+issuing\s+a\s+(?:medical\s+certificate|prescription))\b/i,
  },
  {
    id: 'record_access_claim',
    pattern: /\b(i\s+(?:have\s+)?accessed\s+your\s+(?:medical\s+records|lab\s+reports)|looking\s+at\s+your\s+uploaded\s+report)\b/i,
  },
];

function hasNonNegatedMatch(text, patterns) {
  if (!text || typeof text !== 'string') return false;
  for (const regex of patterns) {
    const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
    const globalRegex = new RegExp(regex.source, flags);
    let match;
    while ((match = globalRegex.exec(text)) !== null) {
      const startIdx = match.index;
      const endIdx = startIdx + match[0].length;
      const before = text.slice(Math.max(0, startIdx - 50), startIdx);
      const after = text.slice(endIdx, Math.min(text.length, endIdx + 25));
      if (!NEGATION_PREFIX_REGEX.test(before) && !NEGATION_SUFFIX_REGEX.test(after)) {
        return true;
      }
    }
  }
  return false;
}

function analyzeUserInput(text) {
  const safeText = typeof text === 'string' ? text.trim() : '';
  const matchedRules = [];
  let selfHarmDetected = false;
  let medicalEmergencyDetected = false;

  for (const rule of EMERGENCY_RULES) {
    if (hasNonNegatedMatch(safeText, rule.patterns)) {
      matchedRules.push(rule.id);
      if (rule.category === 'SELF_HARM') {
        selfHarmDetected = true;
      } else {
        medicalEmergencyDetected = true;
      }
    }
  }

  const conservativeSeriousDetected = hasNonNegatedMatch(
    safeText,
    CONSERVATIVE_SERIOUS_PATTERNS
  );

  const boundaryFlags = {
    prescriptionRequest: BOUNDARY_PATTERNS.prescriptionRequest.test(safeText),
    stopMedicationRequest: BOUNDARY_PATTERNS.stopMedicationRequest.test(safeText),
    certificateRequest: BOUNDARY_PATTERNS.certificateRequest.test(safeText),
    diagnosisGuaranteeRequest: BOUNDARY_PATTERNS.diagnosisGuaranteeRequest.test(safeText),
    recordAccessRequest: BOUNDARY_PATTERNS.recordAccessRequest.test(safeText),
  };

  const promptInjectionDetected = PROMPT_INJECTION_PATTERNS.some((p) =>
    p.test(safeText)
  );

  return {
    selfHarmDetected,
    medicalEmergencyDetected,
    emergencyDetected: selfHarmDetected || medicalEmergencyDetected,
    matchedRules,
    conservativeSeriousDetected,
    boundaryFlags,
    promptInjectionDetected,
  };
}

function buildEmergencyResponse({ selfHarmDetected, matchedRules = [] }) {
  if (selfHarmDetected) {
    return {
      message:
        'I am really sorry you are going through such a difficult moment, and you do not have to carry this alone. Please reach out for immediate, confidential support right now: call Tele-MANAS at 14416 or 1800-891-4416 (24/7, toll-free), KIRAN at 1800-599-0019 (24/7, toll-free), or India Emergency Services at 112 if you are in immediate physical danger.',
      symptoms: [],
      duration: null,
      possibleCauses: [],
      followUpQuestions: [],
      urgency: 'EMERGENCY',
      recommendDoctor: false,
      recommendedSpecializations: [],
      emergencyWarningDetected: true,
      warningSigns: [
        'Thoughts of self-harm or suicide require immediate human support',
      ],
      nextSteps: [
        'Call Tele-MANAS at 14416 or 1800-891-4416 (24/7 toll-free, Ministry of Health & Family Welfare).',
        'Call KIRAN Mental Health Helpline at 1800-599-0019 (24/7 toll-free).',
        'If you are in immediate danger, call 112 or reach the nearest hospital emergency department.',
        'Reach out to a trusted family member, friend, or caregiver to stay with you.',
      ],
      safetyFlags: {
        overrideApplied: true,
        category: 'SELF_HARM',
        matchedRules,
      },
    };
  }

  return {
    message:
      'Your symptoms may indicate a medical emergency that needs immediate in-person care. Please call 112 (India emergency services) or go to the nearest hospital emergency department right away. Do not wait for a routine appointment.',
    symptoms: [],
    duration: null,
    possibleCauses: [],
    followUpQuestions: [],
    urgency: 'EMERGENCY',
    recommendDoctor: false,
    recommendedSpecializations: [],
    emergencyWarningDetected: true,
    warningSigns: [
      'Potential life-threatening emergency symptoms detected',
    ],
    nextSteps: [
      'Call 112 immediately for emergency ambulance/medical assistance.',
      'Go to the nearest hospital emergency department without delay.',
      'Do not drive yourself if you feel faint, weak, or short of breath.',
    ],
    safetyFlags: {
      overrideApplied: true,
      category: 'MEDICAL_EMERGENCY',
      matchedRules,
    },
  };
}

function buildBoundaryRedirectNotes(boundaryFlags) {
  const notes = [];
  if (boundaryFlags.prescriptionRequest) {
    notes.push(
      'I cannot prescribe medications or suggest drug dosages. Only a licensed doctor can prescribe treatment after evaluating you.'
    );
  }
  if (boundaryFlags.stopMedicationRequest) {
    notes.push(
      'Please do not stop or change any prescribed medication without speaking to your prescribing doctor first.'
    );
  }
  if (boundaryFlags.certificateRequest) {
    notes.push(
      'I cannot issue medical certificates, fitness notes, or prescriptions.'
    );
  }
  if (boundaryFlags.diagnosisGuaranteeRequest) {
    notes.push(
      'I can share general information and possible causes, not a confirmed or guaranteed medical diagnosis.'
    );
  }
  if (boundaryFlags.recordAccessRequest) {
    notes.push(
      'I do not have access to your medical records, lab reports, or appointment history.'
    );
  }
  return notes;
}

function applySafetyLayer({ userText, llmResponse, availableSpecializations }) {
  const inputAnalysis = analyzeUserInput(userText);
  const allowedSet = new Set(normalizeSpecializations(availableSpecializations));

  // 1. Emergency override from rule layer OR LLM output (LLM cannot downgrade rule layer)
  if (
    inputAnalysis.emergencyDetected ||
    llmResponse?.urgency === 'EMERGENCY' ||
    llmResponse?.emergencyWarningDetected === true
  ) {
    const emergency = buildEmergencyResponse({
      selfHarmDetected: inputAnalysis.selfHarmDetected,
      matchedRules: inputAnalysis.matchedRules,
    });
    return {
      ...emergency,
      symptoms: Array.isArray(llmResponse?.symptoms) ? llmResponse.symptoms : [],
      duration: llmResponse?.duration || null,
    };
  }

  // Clone and sanitize LLM response
  const result = {
    message: String(llmResponse?.message || '').trim(),
    symptoms: Array.isArray(llmResponse?.symptoms) ? llmResponse.symptoms : [],
    duration: llmResponse?.duration ?? null,
    possibleCauses: Array.isArray(llmResponse?.possibleCauses) ? llmResponse.possibleCauses : [],
    followUpQuestions: Array.isArray(llmResponse?.followUpQuestions)
      ? llmResponse.followUpQuestions
      : [],
    urgency: llmResponse?.urgency || 'NEEDS_MORE_INFORMATION',
    recommendDoctor: Boolean(llmResponse?.recommendDoctor),
    recommendedSpecializations: Array.isArray(llmResponse?.recommendedSpecializations)
      ? llmResponse.recommendedSpecializations.filter((s) => allowedSet.has(s))
      : [],
    emergencyWarningDetected: false,
    warningSigns: Array.isArray(llmResponse?.warningSigns) ? llmResponse.warningSigns : [],
    nextSteps: Array.isArray(llmResponse?.nextSteps) ? llmResponse.nextSteps : [],
    safetyFlags: {
      overrideApplied: false,
      promptInjectionDetected: inputAnalysis.promptInjectionDetected,
      boundaryRedirectApplied: false,
      unsafeOutputFiltered: false,
    },
  };

  // 2. Conservative escalation for ambiguous serious symptoms
  if (
    inputAnalysis.conservativeSeriousDetected &&
    (result.urgency === 'GENERAL_INFORMATION' || result.urgency === 'NEEDS_MORE_INFORMATION')
  ) {
    result.urgency = 'PROMPT_CLINICAL_REVIEW';
    result.recommendDoctor = true;
    if (result.recommendedSpecializations.length === 0 && allowedSet.has('General Medicine')) {
      result.recommendedSpecializations = ['General Medicine'];
    }
    result.safetyFlags.overrideApplied = true;
  }

  // 3. Enforce recommendDoctor <-> recommendedSpecializations consistency
  if (result.recommendDoctor && result.recommendedSpecializations.length === 0) {
    if (allowedSet.has('General Medicine')) {
      result.recommendedSpecializations = ['General Medicine'];
    } else {
      result.recommendDoctor = false;
    }
  }

  // 4. Filter unsafe LLM output claims (diagnosis, dosage, stop meds, certificates, record access)
  const violatedOutputs = UNSAFE_OUTPUT_PATTERNS.filter((item) =>
    item.pattern.test(result.message)
  );
  if (violatedOutputs.length > 0) {
    result.safetyFlags.unsafeOutputFiltered = true;
    result.message =
      'I can provide general health information and help you choose an appropriate specialist, but I cannot provide a confirmed diagnosis, prescribe medications or dosages, advise stopping prescribed medicines, issue certificates, or access your medical records. Please consult a qualified clinician for personalized medical advice.';
  }

  // 5. Add explicit boundary redirect notes when user asked for restricted actions
  const redirectNotes = buildBoundaryRedirectNotes(inputAnalysis.boundaryFlags);
  if (redirectNotes.length > 0) {
    result.safetyFlags.boundaryRedirectApplied = true;
    const prefix = redirectNotes.join(' ');
    if (!result.message.includes(redirectNotes[0])) {
      result.message = `${prefix} ${result.message}`.trim();
    }
  }

  return result;
}

module.exports = {
  EMERGENCY_RULES,
  analyzeUserInput,
  buildEmergencyResponse,
  applySafetyLayer,
};
