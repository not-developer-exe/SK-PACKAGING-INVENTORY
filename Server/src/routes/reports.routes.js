const express = require('express');
const {
  getReportParties,
  getSalesRegister,
  getPurchaseRegister,
  getPartyStatement,
  getPartyItemSales
} = require('../controllers/reportCentre.controller');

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
router.get('/centre/parties', requirePermission('reports.view'), getReportParties);
router.get('/centre/sales', requirePermission('reports.view'), getSalesRegister);
router.get('/centre/purchases', requirePermission('reports.view'), getPurchaseRegister);
router.get('/centre/party-statement', requirePermission('reports.view'), getPartyStatement);
router.get('/centre/party-item-sales', requirePermission('reports.view'), getPartyItemSales);

module.exports = router;
