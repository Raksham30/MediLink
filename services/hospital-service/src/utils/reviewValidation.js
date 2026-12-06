const HTML_TAG_PATTERN = /<[^>]+>/;
const SCRIPT_URI_PATTERN = /(javascript:|vbscript:|data\s*:\s*text\/html|on\w+\s*=)/i;
const LINK_PATTERN = /(https?:\/\/|www\.)\S+/i;

/**
 * Normalizes whitespace and rejects HTML/script payloads or external links.
 * Returns { valid: true, feedback } or { valid: false, message }.
 */
function validateAndNormalizeFeedback(rawFeedback) {
  if (rawFeedback === undefined || rawFeedback === null) {
    return { valid: true, feedback: '' };
  }

  if (typeof rawFeedback !== 'string') {
    return { valid: false, message: 'Feedback must be plain text.' };
  }

  const normalized = rawFeedback.replace(/\s+/g, ' ').trim();

  if (normalized.length > 1000) {
    return {
      valid: false,
      message: 'Feedback cannot exceed 1000 characters.',
    };
  }

  if (HTML_TAG_PATTERN.test(normalized) || SCRIPT_URI_PATTERN.test(normalized)) {
    return {
      valid: false,
      message: 'Feedback must be plain text and cannot contain HTML or script content.',
    };
  }

  if (LINK_PATTERN.test(normalized)) {
    return {
      valid: false,
      message: 'Links and URLs are not permitted in review feedback.',
    };
  }

  return { valid: true, feedback: normalized };
}

function validateRatingInteger(rawRating) {
  if (
    typeof rawRating !== 'number' ||
    !Number.isInteger(rawRating) ||
    rawRating < 1 ||
    rawRating > 5
  ) {
    return {
      valid: false,
      message: 'Rating must be an integer between 1 and 5.',
    };
  }
  return { valid: true, rating: rawRating };
}

module.exports = {
  validateAndNormalizeFeedback,
  validateRatingInteger,
};
