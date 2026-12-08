require('dotenv').config();
const mongoose = require('mongoose');
const Video = require('../models/Video');

const EVERY_MS = 10 * 60 * 1000; // every 10 minutes
const STUCK_AFTER_MS = 60 * 60 * 1000; // stuck for over 1 hour

async function cleanup() {
  const oneHourAgo = new Date(Date.now() - STUCK_AFTER_MS);

  // Failed videos, plus videos stuck in uploaded/processing for too long
  const junk = await Video.find({
    $or: [
      { status: 'failed' },
      { status: { $in: ['uploaded', 'processing'] }, createdAt: { $lt: oneHourAgo } },
    ],
  });

  if (junk.length === 0) return console.log('Cleanup worker: nothing to clean');

  const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'videos' });

  for (const video of junk) {
    try {
      await bucket.delete(video.fileId);
    } catch (err) {
      // File may already be gone, that's fine
    }
    await Video.deleteOne({ _id: video._id });
    console.log(`Cleanup worker: deleted "${video.title}" (${video.status})`);
  }
}

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('Cleanup worker: connected');
    cleanup().catch(console.error);
    setInterval(() => cleanup().catch(console.error), EVERY_MS);
  })
  .catch((err) => {
    console.error('Cleanup could not connect:', err.message);
    process.exit(1);
  });
