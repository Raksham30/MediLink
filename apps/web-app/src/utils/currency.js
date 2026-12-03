/**
 * Formats integer paise into Indian Rupee display string, e.g. 200 -> "₹2.00".
 */
export function formatINR(paise) {
  const num = Number(paise ?? 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return `₹${(num / 100).toFixed(2)}`;
}

/**
 * Formats integer paise as "Free (₹0.00)" when 0, otherwise "₹X.XX".
 */
export function formatFeeDisplay(paise) {
  if (paise === 0) return 'Free (₹0.00)';
  return formatINR(paise);
}

/**
 * Converts integer paise to a clean rupees string for form inputs (e.g. 200 -> "2", 250 -> "2.50").
 */
export function paiseToRupeesInput(paise) {
  if (paise === null || paise === undefined) return '';
  const num = Number(paise);
  if (!Number.isFinite(num)) return '';
  if (num % 100 === 0) return String(num / 100);
  return (num / 100).toFixed(2);
}

/**
 * Validates a rupees input string/number and converts it to integer paise.
 * Supports 0 (free consultation) or >= ₹1.00 (100 paise) up to 2 decimal places.
 */
export function rupeesToPaise(input) {
  if (input === '' || input === null || input === undefined) {
    return { valid: false, message: 'Please enter a consultation fee in rupees.' };
  }

  const trimmed = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return {
      valid: false,
      message: 'Enter a valid non-negative rupee amount with at most 2 decimal places.',
    };
  }

  const paise = Math.round(Number(trimmed) * 100);
  if (!Number.isSafeInteger(paise) || paise < 0) {
    return { valid: false, message: 'Invalid consultation fee amount.' };
  }

  if (paise > 0 && paise < 100) {
    return {
      valid: false,
      message: 'Paid fees must be at least ₹1.00 (or ₹0.00 for a free consultation).',
    };
  }

  return { valid: true, paise };
}

/**
 * Human-readable fee source labels for Admin and Patient UIs.
 */
export function getFeeSourceLabel(level, feeSource) {
  if (level === 'hospital') {
    return 'Hospital default';
  }
  if (level === 'category') {
    return feeSource === 'category' ? 'Category override' : 'Inherited from hospital';
  }
  if (level === 'doctor') {
    if (feeSource === 'doctor') return 'Doctor override';
    if (feeSource === 'category') return 'Inherited from category';
    return 'Inherited from hospital';
  }
  return feeSource || 'Hospital default';
}
