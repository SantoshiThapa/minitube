require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
const Video = require('./models/Video');
const { processNext, refreshStats, cleanup } = require('./jobs');

const app = express();
const PORT = process.env.PORT || 3000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function videoBucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'videos' });
}

// Health check (also used by cron-job.org to keep the service awake)
app.get('/api/health', (req, res) => res.json({ ok: true }));

// List all videos, newest first
app.get('/api/videos', async (req, res) => {
  const videos = await Video.find().sort({ createdAt: -1 }).limit(100);
  res.json(videos);
});

// Upload a video
app.post('/api/videos', upload.single('video'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Video file is required' });

    const title = (req.body.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Title is required' });

    const uploadStream = videoBucket().openUploadStream(req.file.originalname, {
      contentType: req.file.mimetype,
    });
    uploadStream.end(req.file.buffer);
    await new Promise((resolve, reject) => {
      uploadStream.on('finish', resolve);
      uploadStream.on('error', reject);
    });

    const video = await Video.create({
      title,
      description: req.body.description || '',
      fileId: uploadStream.id,
      contentType: req.file.mimetype,
      size: req.file.size,
      status: 'uploaded',
    });

    res.status(201).json(video);
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: 'Upload failed' });
  }
});

// Stream the video (supports Range requests for playback and seeking)
app.get('/api/videos/:id/stream', async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    if (!video || video.status !== 'ready') {
      return res.status(404).json({ error: 'Video not found or not ready' });
    }

    const bucket = videoBucket();
    const files = await bucket.find({ _id: video.fileId }).toArray();
    if (files.length === 0) return res.status(404).json({ error: 'File missing' });

    const total = files[0].length;
    res.set('Content-Type', video.contentType);
    res.set('Accept-Ranges', 'bytes');

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;

      res.status(206);
      res.set({
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': end - start + 1,
      });
      bucket
        .openDownloadStream(video.fileId, { start, end: end + 1 })
        .on('error', () => res.end())
        .pipe(res);
    } else {
      res.set('Content-Length', total);
      bucket
        .openDownloadStream(video.fileId)
        .on('error', () => res.end())
        .pipe(res);
    }
  } catch (err) {
    res.status(400).json({ error: 'Bad video id' });
  }
});

// Count a view
app.post('/api/videos/:id/view', async (req, res) => {
  try {
    const video = await Video.findByIdAndUpdate(
      req.params.id,
      { $inc: { views: 1 } },
      { new: true }
    );
    if (!video) return res.status(404).json({ error: 'Not found' });
    res.json({ views: video.views });
  } catch (err) {
    res.status(400).json({ error: 'Bad video id' });
  }
});

// Delete a video (record and file)
app.delete('/api/videos/:id', async (req, res) => {
  try {
    const video = await Video.findByIdAndDelete(req.params.id);
    if (!video) return res.status(404).json({ error: 'Not found' });
    await videoBucket().delete(video.fileId).catch(() => {});
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: 'Bad video id' });
  }
});

// Stats written by the stats job
app.get('/api/stats', async (req, res) => {
  const stats = await mongoose.connection.db.collection('stats').findOne({ _id: 'global' });
  res.json(stats || { message: 'No stats yet. Wait about a minute.' });
});

// Start: connect to the database, then start the website AND the three jobs
mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    app.listen(PORT, () => console.log(`Running on port ${PORT}`));

    // Job timers (run inside this one service)
    const run = (name, fn) => fn().catch((err) => console.error(`${name} error:`, err.message));
    setInterval(() => run('Processor', processNext), 5 * 1000);       // every 5 seconds
    setInterval(() => run('Stats', refreshStats), 60 * 1000);         // every 1 minute
    setInterval(() => run('Cleanup', cleanup), 10 * 60 * 1000);       // every 10 minutes
    run('Stats', refreshStats);                                       // run once at start
  })
  .catch((err) => {
    console.error('Could not connect to MongoDB:', err.message);
    process.exit(1);
  });