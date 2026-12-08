const E164_REGEX = /^\+[1-9]\d{6,14}$/;

/**
 * Normalize a phone number to strict E.164 format.
 * Supports:
 * - Already E.164 strings (e.g. "+919876543210", "+14155552671")
 * - 10-digit Indian mobile numbers (e.g. "9876543210" -> "+919876543210")
 * - 11-digit Indian numbers starting with 0 (e.g. "09876543210" -> "+919876543210")
 */
const normalizePhoneToE164 = (rawPhone) => {
  if (typeof rawPhone !== 'string') return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;

  // Strip spaces, hyphens, parentheses
  const cleaned = trimmed.replace(/[\s\-()]/g, '');

  if (cleaned.startsWith('+')) {
    return E164_REGEX.test(cleaned) ? cleaned : null;
  }

  if (/^0[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }

  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }

  return null;
};

const isValidE164 = (phone) => typeof phone === 'string' && E164_REGEX.test(phone);

const maskPhone = (phone) => {
  if (!phone || typeof phone !== 'string' || phone.length < 6) return '***';
  return `${phone.slice(0, 3)}******${phone.slice(-4)}`;
};

module.exports = {
  E164_REGEX,
  normalizePhoneToE164,
  isValidE164,
  maskPhone,
};
