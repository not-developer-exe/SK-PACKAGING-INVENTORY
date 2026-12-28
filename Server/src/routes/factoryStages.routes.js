const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');
const { getRsReadyBatches, getStitchingReadyBatches, getDieCuttingReadyBatches, recordRs, recordStitching, recordDieCutting } = require('../controllers/factoryStages.controller');

router.use(protect);
router.get('/rs/ready', requirePermission('conversion.view'), getRsReadyBatches);
router.post('/:id/rs', requirePermission('conversion.record'), recordRs);
router.get('/stitching/ready', requirePermission('conversion.view'), getStitchingReadyBatches);
router.get('/die-cutting/ready', requirePermission('conversion.view'), getDieCuttingReadyBatches);
router.post('/:id/die-cutting', requirePermission('conversion.record'), recordDieCutting);
router.post('/:id/stitching', requirePermission('conversion.record'), recordStitching);
module.exports = router;
