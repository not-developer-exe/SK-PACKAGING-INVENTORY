const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');
const controller = require('../controllers/dieCutting.controller');

router.use(protect);
router.get('/ready', requirePermission('conversion.view'), controller.getReadySheets);
router.get('/history', requirePermission('conversion.view'), controller.getHistory);
router.post('/runs', requirePermission('conversion.record'), controller.recordDieCutting);

module.exports = router;
