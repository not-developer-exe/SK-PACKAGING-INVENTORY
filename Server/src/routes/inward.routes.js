const express = require('express');
const router = express.Router();
const { createDraftReceipt, updateDraftReceipt, cancelReceipt, getReceipts, postReceipt } = require('../controllers/inward.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.use((req, res, next) => { req.companyKey = 'sk-packaging'; next(); });

router.get('/', requirePermission('inward.view'), getReceipts);
router.post('/', requirePermission('inward.create'), createDraftReceipt);
router.patch('/:id', requirePermission('inward.create'), updateDraftReceipt);
router.delete('/:id', requirePermission('inward.post'), cancelReceipt);
router.post('/:id/post', requirePermission('inward.post'), postReceipt);

module.exports = router;