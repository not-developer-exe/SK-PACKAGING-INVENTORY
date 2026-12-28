const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');
const { getRsReadyBatches, getStitchingReadyBatches, recordRs, recordStitching } = require('../controllers/factoryStages.controller');

router.use(protect);
router.get('/rs/ready', requirePermission('conversion.view'), getRsReadyBatches);
router.post('/:id/rs', requirePermission('conversion.record'), recordRs);
router.get('/stitching/ready', requirePermission('conversion.view'), getStitchingReadyBatches);
router.post('/:id/stitching', requirePermission('conversion.record'), recordStitching);
module.exports = router;
