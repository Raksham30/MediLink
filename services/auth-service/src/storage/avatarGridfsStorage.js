const mongoose = require('mongoose');
const { Readable } = require('stream');

const BUCKET_NAME = 'profile_avatars';

const getBucket = () => {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('MongoDB connection is not ready for avatar storage');
  }
  return new mongoose.mongo.GridFSBucket(db, { bucketName: BUCKET_NAME });
};

const uploadAvatarFile = async ({ buffer, filename, contentType, metadata = {} }) => {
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

const getAvatarMetadata = async (fileId) => {
  const bucket = getBucket();
  const objectId = new mongoose.Types.ObjectId(fileId);
  const files = await bucket.find({ _id: objectId }).toArray();
  return files[0] || null;
};

const getAvatarStream = (fileId) => {
  const bucket = getBucket();
  const objectId = new mongoose.Types.ObjectId(fileId);
  return bucket.openDownloadStream(objectId);
};

const deleteAvatarFile = async (fileId) => {
  if (!fileId) return;
  const bucket = getBucket();
  try {
    const objectId = new mongoose.Types.ObjectId(fileId);
    await bucket.delete(objectId);
  } catch (err) {
    if (err.message && err.message.includes('FileNotFound')) {
      return;
    }
    throw err;
  }
};

module.exports = {
  BUCKET_NAME,
  uploadAvatarFile,
  getAvatarMetadata,
  getAvatarStream,
  deleteAvatarFile,
};
