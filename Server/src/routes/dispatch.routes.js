const express = require('express');
const router = express.Router();
const { recordDispatch, recordManualChallan, getAvailableBoxes, getDispatches, cancelDispatch, markDelivered, updateFinishedGoodsQuality } = require('../controllers/dispatch.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requireRole } = require('../middlewares/role.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);

router.get('/boxes', requirePermission('dispatch.view'), getAvailableBoxes);
router.patch('/finished-goods/:id/quality', requireRole('admin'), updateFinishedGoodsQuality);
router.get('/', requirePermission('dispatch.view'), getDispatches)
router.post('/', requirePermission('dispatch.create'), recordDispatch);
router.post('/manual', requirePermission('dispatch.create'), recordManualChallan);
router.patch('/:id/cancel', requireRole('admin'), cancelDispatch);
router.patch('/:id/delivered', requireRole('admin'), markDelivered);

module.exports = router;

