const { GridFSBucket, ObjectId } = require('mongodb');
const mongoose = require('mongoose');
const { Readable } = require('stream');

const BUCKET_NAME = 'medical_reports';

function getBucket() {
  const db = mongoose.connection?.db;
  if (!db) {
    throw new Error('MongoDB connection is not initialized for GridFS storage.');
  }
  return new GridFSBucket(db, { bucketName: BUCKET_NAME });
}

function toObjectId(fileId) {
  if (fileId instanceof ObjectId) return fileId;
  if (typeof fileId === 'string' && ObjectId.isValid(fileId)) {
    return new ObjectId(fileId);
  }
  return null;
}

const gridfsStorage = {
  /**
   * Uploads a validated PDF buffer to GridFS.
   * Cleans up incomplete/aborted uploads automatically on stream error.
   */
  async uploadFile({ buffer, filename, contentType = 'application/pdf', metadata = {} }) {
    const bucket = getBucket();
    const uploadStream = bucket.openUploadStream(filename, {
      contentType,
      metadata,
    });

    const fileId = uploadStream.id;

    return new Promise((resolve, reject) => {
      const readable = Readable.from(buffer);

      const cleanupOnError = async (err) => {
        try {
          await bucket.delete(fileId);
        } catch {
          // Best-effort orphan cleanup
        }
        reject(err);
      };

      readable.on('error', cleanupOnError);
      uploadStream.on('error', cleanupOnError);
      uploadStream.on('finish', () => {
        resolve({
          provider: 'gridfs',
          fileId: String(fileId),
          filename,
          contentType,
          fileSize: buffer.length,
        });
      });

      readable.pipe(uploadStream);
    });
  },

  /**
   * Returns a readable GridFS download stream for the given fileId.
   */
  getFile(fileId) {
    const objectId = toObjectId(fileId);
    if (!objectId) {
      const err = new Error('Invalid file identifier.');
      err.statusCode = 404;
      throw err;
    }
    const bucket = getBucket();
    return bucket.openDownloadStream(objectId);
  },

  /**
   * Deletes a file from GridFS.
   */
  async deleteFile(fileId) {
    const objectId = toObjectId(fileId);
    if (!objectId) return false;
    const bucket = getBucket();
    try {
      await bucket.delete(objectId);
      return true;
    } catch (err) {
      if (err?.message && err.message.includes('FileNotFound')) {
        return false;
      }
      throw err;
    }
  },

  /**
   * Returns stored GridFS file metadata or null.
   */
  async getFileMetadata(fileId) {
    const objectId = toObjectId(fileId);
    if (!objectId) return null;
    const bucket = getBucket();
    const files = await bucket.find({ _id: objectId }).limit(1).toArray();
    return files[0] || null;
  },
};

module.exports = gridfsStorage;
