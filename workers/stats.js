require('dotenv').config();
const mongoose = require('mongoose');
const Video = require('../models/Video');

const EVERY_MS = 60 * 1000; // once a minute

async function refreshStats() {
  // Count videos per status, e.g. { ready: 4, uploaded: 1 }
  const counts = await Video.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]);
  // Add up all views
  const totals = await Video.aggregate([{ $group: { _id: null, views: { $sum: '$views' } } }]);

  const stats = {
    byStatus: Object.fromEntries(counts.map((c) => [c._id, c.count])),
    totalViews: totals[0] ? totals[0].views : 0,
    updatedAt: new Date(),
  };

  await mongoose.connection.db
    .collection('stats')
    .updateOne({ _id: 'global' }, { $set: stats }, { upsert: true });

  console.log('Stats worker: saved', JSON.stringify(stats));
}

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('Stats worker: connected');
    refreshStats().catch(console.error);
    setInterval(() => refreshStats().catch(console.error), EVERY_MS);
  })
  .catch((err) => {
    console.error('Stats could not connect:', err.message);
    process.exit(1);
  });
