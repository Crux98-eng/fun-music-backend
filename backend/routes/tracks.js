const express = require('express');
const router = express.Router();
const Track = require('../models/Track');
const dotenv = require('dotenv');
const cloudinary = require('cloudinary').v2;
const multer = require('multer');
const streamifier = require('streamifier');
const path = require('path');

dotenv.config();

// configure Cloudinary from env vars (support legacy names too)
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY ,
  api_secret: process.env.CLOUDINARY_API_SECRET 
});


// // Multer in-memory storage for file buffering
 const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

function getExtension(originalName, mimetype) {
  const extFromName = (originalName && path.extname(originalName)) ? path.extname(originalName).replace(/^\./, '').toLowerCase() : '';
  if (extFromName) return extFromName;
  if (!mimetype) return '';
  const mimeMap = {
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/x-m4a': 'm4a',
    'audio/mp4': 'm4a'
  };
  return mimeMap[mimetype] || '';
}

function uploadBufferToCloudinary(buffer, originalName, mimetype) {
  return new Promise((resolve, reject) => {
    const ext = getExtension(originalName, mimetype);
    const uploadOptions = { resource_type: 'raw', folder: 'tracks' };
    // If we can determine an extension (mp3), ask Cloudinary to use that format
    if (ext) uploadOptions.format = ext;
    // Preserve original filename when possible (Cloudinary will still ensure uniqueness)
    uploadOptions.use_filename = true;
    uploadOptions.unique_filename = false;

    const uploadStream = cloudinary.uploader.upload_stream(
      uploadOptions,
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
      const result = await uploadBufferToCloudinary(file.buffer, file.originalname, file.mimetype);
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
