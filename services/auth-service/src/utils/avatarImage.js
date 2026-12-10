const sharp = require('sharp');

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const getMaxAvatarBytes = () => {
  const mb = Number(process.env.MAX_PROFILE_IMAGE_SIZE_MB || 5);
  return (Number.isFinite(mb) && mb > 0 ? mb : 5) * 1024 * 1024;
};

const getAvatarDimensions = () => {
  const width = Number(process.env.PROFILE_IMAGE_WIDTH || 512);
  const height = Number(process.env.PROFILE_IMAGE_HEIGHT || 512);
  return {
    width: Number.isFinite(width) && width > 0 ? width : 512,
    height: Number.isFinite(height) && height > 0 ? height : 512,
  };
};

/**
 * Inspect magic bytes to ensure the buffer is truly JPEG, PNG, or WebP (never SVG or HTML/script).
 */
const detectImageMagicMime = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // Reject SVG / XML / HTML payloads explicitly
  const headText = buffer.subarray(0, Math.min(buffer.length, 256)).toString('utf8').trimStart().toLowerCase();
  if (headText.startsWith('<svg') || headText.startsWith('<?xml') || headText.includes('<svg')) {
    return 'image/svg+xml';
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
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
};

/**
 * Validate, square-crop/resize to 512x512, and strip all EXIF/metadata.
 */
const processAvatarImage = async ({ buffer, mimetype }) => {
  const maxBytes = getMaxAvatarBytes();
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error('Profile image file is required.');
    err.statusCode = 400;
    throw err;
  }

  if (buffer.length > maxBytes) {
    const err = new Error(`Profile image exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    err.statusCode = 400;
    throw err;
  }

  if (mimetype === 'image/svg+xml') {
    const err = new Error('SVG images are not allowed. Upload a JPEG, PNG, or WebP image.');
    err.statusCode = 400;
    throw err;
  }

  const detectedMime = detectImageMagicMime(buffer);
  if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
    const err = new Error('Invalid image format. Only JPEG, PNG, and WebP images are supported.');
    err.statusCode = 400;
    throw err;
  }

  if (mimetype && !ALLOWED_MIME_TYPES.has(mimetype)) {
    const err = new Error('Unsupported file MIME type. Only JPEG, PNG, and WebP are allowed.');
    err.statusCode = 400;
    throw err;
  }

  const { width, height } = getAvatarDimensions();

  // .rotate() normalizes EXIF orientation before resizing; omitting .withMetadata() strips EXIF/XMP/IPTC
  const outputBuffer = await sharp(buffer)
    .rotate()
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .webp({ quality: 88 })
    .toBuffer();

  return {
    buffer: outputBuffer,
    mimeType: 'image/webp',
    fileSize: outputBuffer.length,
    width,
    height,
  };
};

module.exports = {
  ALLOWED_MIME_TYPES,
  getMaxAvatarBytes,
  getAvatarDimensions,
  detectImageMagicMime,
  processAvatarImage,
};
