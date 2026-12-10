const gridfsStorage = require('./gridfsStorage');

function getStorageProvider() {
  const provider = (
    process.env.MEDICAL_FILE_STORAGE_PROVIDER || 'gridfs'
  )
    .trim()
    .toLowerCase();

  if (provider === 'gridfs') {
    return gridfsStorage;
  }

  throw new Error(
    `Unsupported MEDICAL_FILE_STORAGE_PROVIDER "${provider}". Supported providers: gridfs.`
  );
}

module.exports = {
  getStorageProvider,
};
