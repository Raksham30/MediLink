const crypto = require('crypto');
const path = require('path');
const { PDFDocument } = require('pdf-lib');

const DEFAULT_MAX_FILE_SIZE_MB = 20;
const DEFAULT_MAX_USER_STORAGE_MB = 200;

function getMaxFileSizeBytes() {
  const mb = Number(process.env.MAX_MEDICAL_REPORT_SIZE_MB || DEFAULT_MAX_FILE_SIZE_MB);
  return (Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_FILE_SIZE_MB) * 1024 * 1024;
}

function getMaxUserStorageBytes() {
  const mb = Number(
    process.env.MAX_MEDICAL_STORAGE_PER_USER_MB || DEFAULT_MAX_USER_STORAGE_MB
  );
  return (Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_USER_STORAGE_MB) * 1024 * 1024;
}

/**
 * Sanitizes an uploaded filename for display and safe Content-Disposition headers.
 * Strips directory components, control chars, quotes, and non-printable characters.
 */
function sanitizeOriginalFilename(rawName) {
  const base = path.basename(typeof rawName === 'string' ? rawName : 'report.pdf');
  const cleaned = base
    .replace(/[\r\n\0"\\/<>:|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'medical-report.pdf';
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

function generateStoredFilename() {
  return `medreport_${crypto.randomUUID()}.pdf`;
}

function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Validates that a buffer is a real, non-empty, unencrypted, well-formed PDF.
 * Checks %PDF- magic bytes and parses with pdf-lib (never trusts extension or client MIME).
 */
async function validatePdfBuffer(buffer, { maxBytes = getMaxFileSizeBytes() } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, statusCode: 400, message: 'Uploaded file is empty.' };
  }

  if (buffer.length > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return {
      valid: false,
      statusCode: 413,
      message: `PDF exceeds maximum allowed size of ${maxMb} MB.`,
    };
  }

  const header = buffer.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    return {
      valid: false,
      statusCode: 400,
      message: 'Invalid file format. Only valid PDF documents are accepted.',
    };
  }

  try {
    const pdfDoc = await PDFDocument.load(buffer, {
      ignoreEncryption: false,
      updateMetadata: false,
    });
    const pageCount = pdfDoc.getPageCount();
    if (!Number.isInteger(pageCount) || pageCount < 1) {
      return {
        valid: false,
        statusCode: 400,
        message: 'PDF document contains no readable pages.',
      };
    }

    return {
      valid: true,
      pageCount,
      fileSize: buffer.length,
      checksum: computeSha256(buffer),
    };
  } catch (err) {
    const msg = String(err?.message || '').toLowerCase();
    if (msg.includes('encrypt')) {
      return {
        valid: false,
        statusCode: 400,
        message: 'Encrypted or password-protected PDF files are not supported.',
      };
    }
    return {
      valid: false,
      statusCode: 400,
      message: 'Malformed or corrupted PDF file.',
    };
  }
}

module.exports = {
  getMaxFileSizeBytes,
  getMaxUserStorageBytes,
  sanitizeOriginalFilename,
  generateStoredFilename,
  computeSha256,
  validatePdfBuffer,
};
