const mongoose = require('mongoose');
const Video = require('./models/Video');

// JOB 1: Processor. Takes one "uploaded" video and marks it "ready".
async function processNext() {
  const video = await Video.findOneAndUpdate(
    { status: 'uploaded' },
    { $set: { status: 'processing' } },
    { sort: { createdAt: 1 }, new: true }
  );
  if (!video) return;

  try {
    console.log(`Processor: working on "${video.title}"`);
    await new Promise((r) => setTimeout(r, 5000)); // pretend work (ffmpeg would go here)
    video.status = 'ready';
    video.processedAt = new Date();
    await video.save();
    console.log(`Processor: "${video.title}" is ready`);
  } catch (err) {
    console.error('Processor error:', err.message);
    await Video.updateOne({ _id: video._id }, { $set: { status: 'failed' } });
  }
}

// JOB 2: Stats. Counts videos and views, saves the result.
async function refreshStats() {
  const counts = await Video.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]);
  const totals = await Video.aggregate([{ $group: { _id: null, views: { $sum: '$views' } } }]);

  const stats = {
    byStatus: Object.fromEntries(counts.map((c) => [c._id, c.count])),
    totalViews: totals[0] ? totals[0].views : 0,
    updatedAt: new Date(),
  };

  await mongoose.connection.db
    .collection('stats')
    .updateOne({ _id: 'global' }, { $set: stats }, { upsert: true });

  console.log('Stats: saved', JSON.stringify(stats));
}

// JOB 3: Cleanup. Deletes failed videos and ones stuck for over an hour.
async function cleanup() {
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const junk = await Video.find({
    $or: [
      { status: 'failed' },
      { status: { $in: ['uploaded', 'processing'] }, createdAt: { $lt: oneHourAgo } },
    ],
  });

  const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'videos' });
  for (const video of junk) {
    await bucket.delete(video.fileId).catch(() => {});
    await Video.deleteOne({ _id: video._id });
    console.log(`Cleanup: deleted "${video.title}" (${video.status})`);
  }
}

module.exports = { processNext, refreshStats, cleanup };