const express = require('express');
const router = express.Router();
const { getTukdeStock, createOpeningTukdeStock, verifyTukdeWeight } = require('../controllers/tukdeStock.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/', requirePermission('tukde.view'), getTukdeStock);
router.post('/opening-stock', requirePermission('tukde.manage'), createOpeningTukdeStock);
router.patch('/:id/verify', requirePermission('tukde.manage'), verifyTukdeWeight);

module.exports = router;
