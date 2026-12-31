const express = require('express');
const router = express.Router();
const {
  getOpeningStockAdjustments,
  createOpeningStockAdjustment,
  getAuditLogs
} = require('../controllers/openingStock.controller');
const { protect } = require('../middlewares/auth.middleware');
const { getReconciliationCandidates, getStockReconciliations, postStockReconciliation, correctReelOriginalWeight } = require('../controllers/stockReconciliation.controller');
const { requireRole } = require('../middlewares/role.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/opening-stock', requireRole('admin'), getOpeningStockAdjustments);
router.post('/opening-stock', requireRole('admin'), createOpeningStockAdjustment);
router.get('/audit', requireRole('admin'), getAuditLogs);
router.get('/stock-reconciliation/candidates', requirePermission('stockReconciliation.view'), getReconciliationCandidates);
router.get('/stock-reconciliation', requirePermission('stockReconciliation.view'), getStockReconciliations);
router.post('/stock-reconciliation', requirePermission('stockReconciliation.record'), postStockReconciliation);
router.patch('/reels/:id/weight', requirePermission('stockReconciliation.record'), correctReelOriginalWeight);

module.exports = router;
