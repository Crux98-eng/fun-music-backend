const express = require('express');
const router = express.Router();
const Track = require('../models/Track');
const dotenv = require('dotenv');
const cloudinary = require('cloudinary').v2;
const multer = require('multer');
const streamifier = require('streamifier');

dotenv.config();

// configure Cloudinary from env vars (support legacy names too)
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY ,
  api_secret: process.env.CLOUDINARY_API_SECRET 
});

// Multer in-memory storage for file buffering
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

function uploadBufferToCloudinary(buffer, filename) {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      { resource_type: 'raw', folder: 'tracks' },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );

    streamifier.createReadStream(buffer).pipe(uploadStream);
  });
}

// GET /api/tracks - return all tracks
router.get('/', async (req, res, next) => {
  try {
    const tracks = await Track.find().sort({ createdAt: -1 });
    res.json(tracks);
  } catch (err) {
    next(err);
  }
});

// POST /api/tracks - add new track
// Accepts either a multipart/form-data file field named `file`, or a JSON body with `url`.
router.post('/', upload.single('file'), async (req, res, next) => {
  try {
    const { title, artist, url: bodyUrl, cover } = req.body;
    if (!title || !artist) {
      return res.status(400).json({ error: 'title and artist are required' });
    }

    let finalUrl = bodyUrl;
    let cloudinaryPublicId = undefined;

    // If a file was uploaded, upload it to Cloudinary and set the track URL
    if (req.file && req.file.buffer) {
      const file = req.file;
      const result = await uploadBufferToCloudinary(file.buffer, file.originalname);
      finalUrl = result.secure_url;
      cloudinaryPublicId = result.public_id;
    }

    if (!finalUrl) {
      return res.status(400).json({ error: 'Either a file (multipart/form-data) or a url in the body is required' });
    }

    const trackData = { title, artist, url: finalUrl, cover };
    if (cloudinaryPublicId) trackData.cloudinaryPublicId = cloudinaryPublicId;

    const track = new Track(trackData);
    await track.save();
    res.status(201).json(track);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/tracks/:id - delete track by id (also removes file from Cloudinary when available)
router.delete('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const track = await Track.findById(id);
    if (!track) return res.status(404).json({ error: 'Track not found' });

    // If track was uploaded to Cloudinary, attempt to remove it
    if (track.cloudinaryPublicId) {
      try {
        await cloudinary.uploader.destroy(track.cloudinaryPublicId, { resource_type: 'raw' });
      } catch (cloudErr) {
        // Log and continue with deletion of DB record
        console.warn('Failed to delete file from Cloudinary:', cloudErr && cloudErr.message ? cloudErr.message : cloudErr);
      }
    }

    await Track.findByIdAndDelete(id);
    res.json({ message: 'Track deleted', id: track._id });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
