const mongoose = require('mongoose');

const { Schema } = mongoose;


const TrackSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    artist: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    cover: { type: String, trim: true },
    cloudinaryPublicId: { type: String, trim: true }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Track', TrackSchema);
