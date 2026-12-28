const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');
const { getCutSheetOptions, getDuplexOptions, getPrintedBatches, getPrintingRuns, recordPrinting, recordDuplexPrinting } = require('../controllers/printing.controller');

router.use(protect);
router.get('/cut-sheets', requirePermission('pasting.view'), getCutSheetOptions);
router.get('/batches', requirePermission('pasting.view'), getPrintedBatches);
router.get('/duplex', requirePermission('pasting.view'), getDuplexOptions);
router.get('/runs', requirePermission('pasting.view'), getPrintingRuns);
router.post('/runs', requirePermission('reelCutting.record'), recordPrinting);
router.post('/duplex-runs', requirePermission('pasting.record'), recordDuplexPrinting);
module.exports = router;
