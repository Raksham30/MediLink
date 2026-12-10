const {
  validateFeePaise,
  resolveConsultationFee,
} = require('../../services/hospital-service/src/utils/pricing');

describe('Simran Arora (2410998585) - Hospital Authoritative Pricing', () => {
  test('1. validateFeePaise accepts 0 paise (free) and >= 100 paise integer values', () => {
    expect(validateFeePaise(0)).toEqual({ valid: true, value: 0 });
    expect(validateFeePaise(50000)).toEqual({ valid: true, value: 50000 });
  });

  test('2. validateFeePaise rejects negative values and paid fees under 100 paise', () => {
    const neg = validateFeePaise(-100);
    expect(neg.valid).toBe(false);

    const tooLow = validateFeePaise(50);
    expect(tooLow.valid).toBe(false);
    expect(tooLow.message).toMatch(/100 paise/i);
  });

  test('3. validateFeePaise rejects non-integer floats and respects allowNull option', () => {
    expect(validateFeePaise(199.5).valid).toBe(false);
    expect(validateFeePaise(null, { allowNull: false }).valid).toBe(false);
    expect(validateFeePaise(null, { allowNull: true })).toEqual({ valid: true, value: null });
  });

  test('4. resolveConsultationFee enforces Doctor > Category > Hospital hierarchy', () => {
    const hospital = { defaultFee: 30000 };
    const category = { defaultFee: 45000 };
    const doctor = { consultationFee: 80000 };

    expect(resolveConsultationFee(hospital, category, doctor)).toEqual({
      amount: 80000,
      currency: 'INR',
      feeSource: 'doctor',
    });

    expect(resolveConsultationFee(hospital, category, { consultationFee: null })).toEqual({
      amount: 45000,
      currency: 'INR',
      feeSource: 'category',
    });

    expect(resolveConsultationFee(hospital, { defaultFee: null }, { consultationFee: null })).toEqual({
      amount: 30000,
      currency: 'INR',
      feeSource: 'hospital',
    });
  });

  test('5. resolveConsultationFee preserves explicit 0 paise free doctor fee without fallback', () => {
    const res = resolveConsultationFee(
      { defaultFee: 50000 },
      { defaultFee: 40000 },
      { consultationFee: 0 }
    );
    expect(res).toEqual({
      amount: 0,
      currency: 'INR',
      feeSource: 'doctor',
    });
  });
});
