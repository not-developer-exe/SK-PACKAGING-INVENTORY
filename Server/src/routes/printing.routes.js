const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');
const { getCutSheetOptions, getDuplexOptions, getPrintedBatches, getPrintingRuns, recordPrinting } = require('../controllers/printing.controller');

router.use(protect);
router.get('/cut-sheets', requirePermission('reelCutting.view'), getCutSheetOptions);
router.get('/batches', requirePermission('pasting.view'), getPrintedBatches);
router.get('/duplex', requirePermission('pasting.view'), getDuplexOptions);
router.get('/runs', requirePermission('reelCutting.view'), getPrintingRuns);
router.post('/runs', requirePermission('reelCutting.record'), recordPrinting);
module.exports = router;
