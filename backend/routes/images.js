const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const crypto = require('crypto');
const router = express.Router();
const authenticate = require('../middleware/auth');
const { uploadVariants, deleteImageUrls } = require('../lib/r2');
const logger = require('../lib/logger');

const SIZES = [400, 800, 1200];
const ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const MIME_ERROR = 'Solo se permiten imágenes (JPEG, PNG o WebP)';
const SHARP_OPTIONS = { limitInputPixels: 40_000_000, failOn: 'error' };

function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    return null;
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function buildFolder(slug) {
  if (slug && typeof slug === 'string') {
    const sanitized = slug
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    if (sanitized) {
      const fragment = crypto.randomUUID().slice(0, 8);
      return `products/${sanitized}-${fragment}`;
    }
  }
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIMES.includes(file.mimetype)) {
      return cb(null, true);
    }
    const error = new Error(MIME_ERROR);
    error.mime = true;
    cb(error);
  },
});

// POST /api/images — solo admin: sube una imagen, genera variantes WebP y las guarda en R2.
router.post('/', authenticate, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Debes adjuntar una imagen' });
    }

    const detectedMime = detectImageMime(req.file.buffer);
    if (!detectedMime || detectedMime !== req.file.mimetype) {
      return res.status(400).json({
        error: 'Archivo de imagen inválido: debe ser un JPEG, PNG o WebP real y coincidir con su tipo MIME.',
      });
    }

    const variants = [];
    for (const width of SIZES) {
      const buffer = await sharp(req.file.buffer, SHARP_OPTIONS)
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      variants.push({ width, buffer });
    }

    const result = await uploadVariants(variants, buildFolder(req.body.slug));
    logger.info({ folder: buildFolder(req.body.slug), variantCount: result.variants.length }, 'Image uploaded');
    res.status(201).json({ variants: result.variants, primaryUrl: result.primaryUrl });
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    if (err instanceof multer.MulterError) {
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'La imagen no puede superar los 5 MB' : err.message;
      return res.status(400).json({ error: message });
    }
    if (err && err.mime) {
      return res.status(400).json({ error: MIME_ERROR });
    }
    logger.error({ err }, 'Image processing/upload failed');
    res.status(400).json({ error: 'No se pudo procesar la imagen. Verifica que sea un archivo de imagen válido.' });
  }
});

// DELETE /api/images — admin: borra imágenes de R2 por URL (cleanup de huérfanas).
router.delete('/', authenticate, async (req, res, next) => {
  try {
    const { urls } = req.body || {};
    if (!Array.isArray(urls) || !urls.length) {
      return res.status(400).json({ error: 'Se requiere un array de URLs' });
    }
    if (!urls.every(url => typeof url === 'string' && url.trim() !== '')) {
      return res.status(400).json({ error: 'Las URLs deben ser strings no vacíos' });
    }
    await deleteImageUrls(urls);
    res.json({ deleted: urls.length });
  } catch (err) {
    if (err && err.name === 'CastError') return next(err);
    logger.error({ err, urlCount: urls?.length }, 'Failed to delete images');
    res.status(500).json({ error: 'Error al eliminar imágenes' });
  }
});

module.exports = router;
