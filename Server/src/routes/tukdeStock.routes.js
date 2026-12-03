const express = require('express');
const router = express.Router();
const { getTukdeStock, verifyTukdeWeight } = require('../controllers/tukdeStock.controller');
const { protect } = require('../middlewares/auth.middleware');

router.use(protect);
router.get('/', getTukdeStock);
router.patch('/:id/verify', verifyTukdeWeight);

module.exports = router;
