const DEFAULT_CONSULTATION_FEE_PAISE = 200;
const MIN_RAZORPAY_AMOUNT_PAISE = 100;
const CURRENCY = 'INR';

/**
 * Validates that a fee (in paise) is either null (when allowNull is true)
 * or a non-negative safe integer >= 100 paise (or exactly 0 for free consultations).
 */
function validateFeePaise(rawValue, { allowNull = false } = {}) {
  if (rawValue === null || rawValue === undefined) {
    if (allowNull) {
      return { valid: true, value: null };
    }
    return {
      valid: false,
      message: 'Consultation fee is required and must be a valid integer in paise.',
    };
  }

  if (typeof rawValue !== 'number' || !Number.isFinite(rawValue) || !Number.isSafeInteger(rawValue)) {
    return {
      valid: false,
      message: 'Consultation fee must be a safe integer in paise.',
    };
  }

  if (rawValue < 0) {
    return {
      valid: false,
      message: 'Consultation fee cannot be negative.',
    };
  }

  if (rawValue > 0 && rawValue < MIN_RAZORPAY_AMOUNT_PAISE) {
    return {
      valid: false,
      message:
        'Paid consultation fee must be at least ₹1.00 (100 paise), or ₹0.00 (0 paise) for a free consultation.',
    };
  }

  return { valid: true, value: rawValue };
}

/**
 * Resolves the effective consultation fee dynamically across the 3-level hierarchy:
 * Doctor fee > Category fee > Hospital default fee.
 *
 * Uses strict null/undefined checks so explicit 0 (free consultation) is preserved.
 */
function resolveConsultationFee(hospital, category, doctor) {
  if (doctor && doctor.consultationFee !== null && doctor.consultationFee !== undefined) {
    return {
      amount: doctor.consultationFee,
      currency: CURRENCY,
      feeSource: 'doctor',
    };
  }

  if (category && category.defaultFee !== null && category.defaultFee !== undefined) {
    return {
      amount: category.defaultFee,
      currency: CURRENCY,
      feeSource: 'category',
    };
  }

  if (hospital && hospital.defaultFee !== null && hospital.defaultFee !== undefined) {
    return {
      amount: hospital.defaultFee,
      currency: CURRENCY,
      feeSource: 'hospital',
    };
  }

  return {
    amount: DEFAULT_CONSULTATION_FEE_PAISE,
    currency: CURRENCY,
    feeSource: 'hospital',
  };
}

/**
 * Finds a category on a hospital document by subdocument _id or by category name.
 */
function findCategoryOnHospital(hospital, categoryIdentifier) {
  if (!hospital || !categoryIdentifier) return null;
  const target = decodeURIComponent(String(categoryIdentifier)).trim();
  if (!target) return null;

  const categories = Array.isArray(hospital.categories) ? hospital.categories : [];

  // 1. Match by subdocument _id
  const byId = categories.find((c) => c._id && String(c._id) === target);
  if (byId) return byId;

  // 2. Exact name match
  const byExactName = categories.find((c) => c.name === target);
  if (byExactName) return byExactName;

  // 3. Case-insensitive name match
  const lowerTarget = target.toLowerCase();
  const byLowerName = categories.find(
    (c) => typeof c.name === 'string' && c.name.trim().toLowerCase() === lowerTarget
  );
  if (byLowerName) return byLowerName;

  // 4. Fallback to departments array if categories haven't been synced yet
  const departments = Array.isArray(hospital.departments) ? hospital.departments : [];
  const deptName = departments.find((d) => String(d).trim().toLowerCase() === lowerTarget);
  if (deptName) {
    return { name: deptName, defaultFee: null };
  }

  return null;
}

/**
 * Synchronizes `hospital.categories` and `hospital.departments` in-place
 * while preserving any existing category fee overrides.
 */
function syncCategoriesAndDepartments(hospital) {
  const existingCategories = Array.isArray(hospital.categories) ? hospital.categories : [];
  const existingDepts = Array.isArray(hospital.departments) ? hospital.departments : [];
  const doctorSpecs = Array.isArray(hospital.doctors)
    ? hospital.doctors.map((d) => d.specialization).filter(Boolean)
    : [];

  const categoryByName = new Map();
  for (const cat of existingCategories) {
    if (cat && cat.name) {
      const trimmed = String(cat.name).trim();
      if (trimmed) {
        categoryByName.set(trimmed.toLowerCase(), {
          _id: cat._id,
          name: trimmed,
          defaultFee: cat.defaultFee !== undefined ? cat.defaultFee : null,
        });
      }
    }
  }

  const orderedNames = [];
  const seenLower = new Set();

  for (const name of [...existingDepts, ...existingCategories.map((c) => c.name), ...doctorSpecs]) {
    if (!name) continue;
    const trimmed = String(name).trim();
    const lower = trimmed.toLowerCase();
    if (!trimmed || seenLower.has(lower)) continue;
    seenLower.add(lower);
    orderedNames.push(trimmed);

    if (!categoryByName.has(lower)) {
      categoryByName.set(lower, {
        name: trimmed,
        defaultFee: null,
      });
    }
  }

  hospital.departments = orderedNames;
  hospital.categories = orderedNames.map((n) => categoryByName.get(n.toLowerCase()));
}

/**
 * Dynamically formats a hospital document with resolved effective consultation fees
 * for the hospital, each category, and each doctor without persisting derived values.
 */
function formatHospitalWithPricing(hospitalDoc) {
  if (!hospitalDoc) return null;
  const plain = typeof hospitalDoc.toObject === 'function' ? hospitalDoc.toObject() : { ...hospitalDoc };

  const hospitalDefaultFee =
    plain.defaultFee !== null && plain.defaultFee !== undefined
      ? plain.defaultFee
      : DEFAULT_CONSULTATION_FEE_PAISE;

  const rawCategories = Array.isArray(plain.categories) ? plain.categories : [];
  const deptNames = Array.isArray(plain.departments) ? plain.departments : [];

  // Build effective category list covering all departments
  const catMap = new Map();
  for (const cat of rawCategories) {
    if (cat && cat.name) {
      catMap.set(cat.name.trim().toLowerCase(), cat);
    }
  }
  const allCatNames = [];
  const seen = new Set();
  for (const name of [...deptNames, ...rawCategories.map((c) => c.name)]) {
    if (!name) continue;
    const trimmed = String(name).trim();
    const lower = trimmed.toLowerCase();
    if (!trimmed || seen.has(lower)) continue;
    seen.add(lower);
    allCatNames.push(trimmed);
  }

  const categories = allCatNames.map((name) => {
    const existing = catMap.get(name.toLowerCase());
    const overrideFee =
      existing && existing.defaultFee !== undefined ? existing.defaultFee : null;
    const resolved = resolveConsultationFee({ defaultFee: hospitalDefaultFee }, { defaultFee: overrideFee }, null);
    return {
      _id: existing && existing._id ? String(existing._id) : undefined,
      name,
      defaultFee: overrideFee,
      effectiveFee: resolved.amount,
      feeSource: resolved.feeSource,
      currency: resolved.currency,
    };
  });

  const doctors = (Array.isArray(plain.doctors) ? plain.doctors : []).map((doc) => {
    const spec = doc.specialization || 'General Medicine';
    const cat = categories.find((c) => c.name.toLowerCase() === spec.trim().toLowerCase()) || null;
    const docOverride = doc.consultationFee !== undefined ? doc.consultationFee : null;
    const resolved = resolveConsultationFee(
      { defaultFee: hospitalDefaultFee },
      cat,
      { consultationFee: docOverride }
    );
    return {
      ...doc,
      consultationFee: docOverride,
      effectiveFee: resolved.amount,
      feeSource: resolved.feeSource,
      currency: resolved.currency,
    };
  });

  return {
    ...plain,
    defaultFee: hospitalDefaultFee,
    currency: CURRENCY,
    categories,
    doctors,
  };
}

module.exports = {
  DEFAULT_CONSULTATION_FEE_PAISE,
  MIN_RAZORPAY_AMOUNT_PAISE,
  CURRENCY,
  validateFeePaise,
  resolveConsultationFee,
  findCategoryOnHospital,
  syncCategoriesAndDepartments,
  formatHospitalWithPricing,
};
