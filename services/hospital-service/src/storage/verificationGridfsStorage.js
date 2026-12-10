const mongoose = require('mongoose');
const { Readable } = require('stream');

const BUCKET_NAME = 'doctor_verifications';
const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const getMaxDocBytes = () => {
  const mb = Number(process.env.MAX_VERIFICATION_DOC_SIZE_MB || 5);
  return (Number.isFinite(mb) && mb > 0 ? mb : 5) * 1024 * 1024;
};

const detectDocMagicMime = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return null;

  const headText = buffer.subarray(0, Math.min(buffer.length, 256)).toString('utf8').trimStart().toLowerCase();
  if (headText.startsWith('<svg') || headText.startsWith('<?xml') || headText.includes('<svg')) {
    return 'image/svg+xml';
  }

  // PDF: %PDF-
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
};

const validateVerificationDocument = ({ buffer, mimetype }) => {
  const maxBytes = getMaxDocBytes();
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error('Verification document cannot be empty.');
    err.statusCode = 400;
    throw err;
  }
  if (buffer.length > maxBytes) {
    const err = new Error(`Verification document exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    err.statusCode = 400;
    throw err;
  }

  const detected = detectDocMagicMime(buffer);
  if (!detected || !ALLOWED_DOC_MIMES.has(detected)) {
    const err = new Error('Invalid document format. Only PDF, JPEG, PNG, and WebP files are allowed.');
    err.statusCode = 400;
    throw err;
  }

  if (mimetype && !ALLOWED_DOC_MIMES.has(mimetype)) {
    const err = new Error('Unsupported document MIME type.');
    err.statusCode = 400;
    throw err;
  }

  return detected;
};

const getBucket = () => {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('MongoDB connection is not ready for verification storage');
  }
  return new mongoose.mongo.GridFSBucket(db, { bucketName: BUCKET_NAME });
};

const uploadVerificationDoc = async ({ buffer, filename, contentType, metadata = {} }) => {
  const bucket = getBucket();
  return new Promise((resolve, reject) => {
    const readable = Readable.from(buffer);
    const uploadStream = bucket.openUploadStream(filename, {
      contentType,
      metadata,
    });

    uploadStream.on('error', reject);
    uploadStream.on('finish', () => {
      resolve({
        fileId: uploadStream.id.toString(),
        filename,
        contentType,
        length: buffer.length,
      });
    });

    readable.pipe(uploadStream);
  });
};

const getVerificationDocMetadata = async (fileId) => {
  const bucket = getBucket();
  const objectId = new mongoose.Types.ObjectId(fileId);
  const files = await bucket.find({ _id: objectId }).toArray();
  return files[0] || null;
};

const getVerificationDocStream = (fileId) => {
  const bucket = getBucket();
  const objectId = new mongoose.Types.ObjectId(fileId);
  return bucket.openDownloadStream(objectId);
};

module.exports = {
  BUCKET_NAME,
  ALLOWED_DOC_MIMES,
  getMaxDocBytes,
  detectDocMagicMime,
  validateVerificationDocument,
  uploadVerificationDoc,
  getVerificationDocMetadata,
  getVerificationDocStream,
};
