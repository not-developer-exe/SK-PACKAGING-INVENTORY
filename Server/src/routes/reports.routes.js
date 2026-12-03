const express = require('express');
const router = express.Router();
const { getProfitLoss } = require('../controllers/profitLoss.controller');
const { getActivityReport } = require('../controllers/activityReport.controller');
const { getFinancialHealth } = require('../controllers/financialHealth.controller');
const { getInventoryValuation } = require('../controllers/inventoryValuation.controller');
const { getSalesDispatchReconciliation } = require('../controllers/salesDispatchReconciliation.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/profit-loss', requirePermission('reports.view'), getProfitLoss);
router.get('/activity', requirePermission('reports.view'), getActivityReport);
router.get('/financial-health', requirePermission('reports.view'), getFinancialHealth);
router.get('/inventory-valuation', requirePermission('reports.view'), getInventoryValuation);
router.get('/sales-dispatch-reconciliation', requirePermission('reports.view'), getSalesDispatchReconciliation);

module.exports = router;
