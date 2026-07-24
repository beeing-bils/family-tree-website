const express = require('express');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const verifyToken = require('../middleware/auth');
const FamilyTree = require('../models/FamilyTree');

const router = express.Router();

router.use(verifyToken);

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png'];
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png'];
const MAX_FILE_SIZE = 2 * 1024 * 1024;

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_MIME_TYPES.includes(file.mimetype) && ALLOWED_EXTENSIONS.includes(ext)) {
      return cb(null, true);
    }
    cb(new Error('Only JPG and PNG files are allowed'));
  },
});

function parseTreeBody(req, res) {
  const { persons, unions } = req.body;
  if (!Array.isArray(persons) || !Array.isArray(unions)) {
    res.status(400).json({ error: 'persons and unions must be arrays' });
    return null;
  }
  return { persons, unions };
}

router.post('/upload', (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File exceeds the 2MB size limit' });
      }
      return res.status(400).json({ error: err.message });
    }
    if (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    return res.status(200).json({
      success: true,
      photoUrl: `/uploads/${req.file.filename}`,
    });
  });
});

router.get('/', (req, res) => {
  try {
    const tree = FamilyTree.getByUserId(req.user.id);
    if (!tree) {
      return res.status(404).json({ error: 'No family tree found' });
    }
    return res.status(200).json(tree);
  } catch (err) {
    console.error('Get tree error:', err);
    return res.status(500).json({ error: 'Failed to fetch family tree' });
  }
});

router.post('/', (req, res) => {
  const body = parseTreeBody(req, res);
  if (!body) return;

  try {
    if (FamilyTree.getByUserId(req.user.id)) {
      return res.status(409).json({ error: 'A family tree already exists for this account. Use PUT to update it.' });
    }
    const tree = FamilyTree.save(req.user.id, body.persons, body.unions);
    return res.status(201).json(tree);
  } catch (err) {
    console.error('Create tree error:', err);
    return res.status(500).json({ error: 'Failed to save family tree' });
  }
});

router.put('/', (req, res) => {
  const body = parseTreeBody(req, res);
  if (!body) return;

  try {
    if (!FamilyTree.getByUserId(req.user.id)) {
      return res.status(404).json({ error: 'No family tree found to update' });
    }
    const tree = FamilyTree.save(req.user.id, body.persons, body.unions);
    return res.status(200).json(tree);
  } catch (err) {
    console.error('Update tree error:', err);
    return res.status(500).json({ error: 'Failed to update family tree' });
  }
});

router.delete('/', (req, res) => {
  try {
    const tree = FamilyTree.getByUserId(req.user.id);
    if (!tree) {
      return res.status(404).json({ error: 'No family tree found to delete' });
    }
    FamilyTree.delete(tree.id, req.user.id);
    return res.status(204).send();
  } catch (err) {
    console.error('Delete tree error:', err);
    return res.status(500).json({ error: 'Failed to delete family tree' });
  }
});

module.exports = router;
