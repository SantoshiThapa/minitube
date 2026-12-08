const mongoose = require('mongoose');

// One document per uploaded video.
// status flow:  uploaded -> processing -> ready
//                                     \-> failed
const videoSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    fileId: { type: mongoose.Schema.Types.ObjectId, required: true }, // points to the file in GridFS
    contentType: { type: String, default: 'video/mp4' },
    size: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['uploaded', 'processing', 'ready', 'failed'],
      default: 'uploaded',
    },
    views: { type: Number, default: 0 },
    processedAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Video', videoSchema);
