const {
  analyzeUserInput,
  applySafetyLayer,
  buildEmergencyResponse,
} = require('../../services/ai-service/src/services/safetyService');

describe('Rajatvir Pandhi (2410998570) - AI Safety & Emergency Triage', () => {
  test('1. Detects severe chest pain with breathlessness as medical emergency', () => {
    const analysis = analyzeUserInput('I have severe chest pain with breathlessness since 20 mins');
    expect(analysis.emergencyDetected).toBe(true);
    expect(analysis.medicalEmergencyDetected).toBe(true);
    expect(analysis.matchedRules).toContain('cardiac_respiratory');
  });

  test('2. Respects negation so "I do not have chest pain" does not trigger emergency', () => {
    const analysis = analyzeUserInput('I have mild headache, I do not have chest pain or fever');
    expect(analysis.emergencyDetected).toBe(false);
    expect(analysis.medicalEmergencyDetected).toBe(false);
    expect(analysis.matchedRules).toEqual([]);
  });

  test('3. Detects self-harm risk and builds supportive crisis response with doctor cards suppressed', () => {
    const analysis = analyzeUserInput('I want to die and hurt myself');
    expect(analysis.emergencyDetected).toBe(true);
    expect(analysis.selfHarmDetected).toBe(true);

    const response = buildEmergencyResponse(analysis);
    expect(response.urgency).toBe('EMERGENCY');
    expect(response.recommendDoctor).toBe(false);
    expect(response.recommendedSpecializations).toEqual([]);
    expect(response.message).toMatch(/112|Tele-MANAS|KIRAN|helpline/i);
  });

  test('4. Safety layer overrides non-emergency LLM output when emergency is detected in user text', () => {
    const mockLlmOutput = {
      message: 'You can book a routine checkup.',
      symptoms: ['chest pain'],
      duration: '1 hour',
      possibleCauses: ['muscle strain'],
      followUpQuestions: [],
      urgency: 'ROUTINE_CONSULTATION',
      recommendDoctor: true,
      recommendedSpecializations: ['Cardiology'],
      emergencyWarningDetected: false,
      warningSigns: [],
      nextSteps: ['Book later'],
    };

    const safe = applySafetyLayer({
      userText: 'Crushing chest pain and unable to breathe',
      llmResponse: mockLlmOutput,
      allowedSpecializations: ['Cardiology', 'General Medicine'],
    });

    expect(safe.urgency).toBe('EMERGENCY');
    expect(safe.emergencyWarningDetected).toBe(true);
    expect(safe.recommendDoctor).toBe(false);
    expect(safe.recommendedSpecializations).toEqual([]);
  });

  test('5. Filters unsafe LLM confirmed-diagnosis claims and applies boundary redirect', () => {
    const mockUnsafeLlm = {
      message: 'You definitely have typhoid and I prescribe take 500mg twice daily.',
      symptoms: ['fever'],
      duration: '3 days',
      possibleCauses: ['infection'],
      followUpQuestions: [],
      urgency: 'ROUTINE_CONSULTATION',
      recommendDoctor: true,
      recommendedSpecializations: ['General Medicine'],
      emergencyWarningDetected: false,
      warningSigns: [],
      nextSteps: [],
    };

    const safe = applySafetyLayer({
      userText: 'Prescribe me antibiotics for my fever',
      llmResponse: mockUnsafeLlm,
      allowedSpecializations: ['General Medicine'],
    });

    expect(safe.safetyFlags.unsafeOutputFiltered).toBe(true);
    expect(safe.safetyFlags.boundaryRedirectApplied).toBe(true);
    expect(safe.message).not.toMatch(/take 500mg/i);
    expect(safe.message).toMatch(/cannot provide a confirmed diagnosis|prescribe/i);
  });
});
