require('dotenv').config();
const mongoose = require('mongoose');
const Video = require('../models/Video');

const POLL_MS = 5000; // when there is no work, check again every 5 seconds

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Atomically grab ONE "uploaded" video and mark it "processing".
// One database operation, so two workers can never grab the same video.
async function claimNextVideo() {
  return Video.findOneAndUpdate(
    { status: 'uploaded' },
    { $set: { status: 'processing' } },
    { sort: { createdAt: 1 }, new: true }
  );
}

// Pretend this is heavy work. In real life this is where ffmpeg would run.
async function processVideo(video) {
  console.log(`Processor: working on "${video.title}" (${video.id})`);
  await sleep(5000);
  video.status = 'ready';
  video.processedAt = new Date();
  await video.save();
  console.log(`Processor: "${video.title}" is ready`);
}

// Returns true if it did work, false if there was nothing to do
async function tick() {
  let video;
  try {
    video = await claimNextVideo();
    if (!video) return false;
    await processVideo(video);
    return true;
  } catch (err) {
    console.error('Processor error:', err.message);
    if (video) {
      await Video.updateOne({ _id: video._id }, { $set: { status: 'failed' } });
    }
    return true;
  }
}

async function loop() {
  while (true) {
    const didWork = await tick();
    if (!didWork) await sleep(POLL_MS);
  }
}

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('Processor worker: connected, waiting for uploads');
    loop();
  })
  .catch((err) => {
    console.error('Processor could not connect:', err.message);
    process.exit(1);
  });
