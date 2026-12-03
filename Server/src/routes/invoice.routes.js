const express = require('express');
const router = express.Router();
const { getInvoices, getUninvoicedDispatches, getTaxContext, getInvoiceById, createInvoice, createManualInvoice, cancelInvoice, issueDraftInvoice, deleteDraftInvoice } = require('../controllers/invoice.controller');
const { requireRole } = require('../middlewares/role.middleware');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/tax-context', requirePermission('sales.view'), getTaxContext);
router.get('/:id', requirePermission('sales.view'), getInvoiceById);
router.get('/', requirePermission('sales.view'), getInvoices);
router.get('/uninvoiced/:customerId', requirePermission('sales.view'), getUninvoicedDispatches);
router.post('/', requirePermission('sales.create'), createInvoice);
router.post('/manual', requirePermission('sales.create'), createManualInvoice);
router.post('/:id/issue', requirePermission('sales.issue'), issueDraftInvoice);
router.delete('/:id/draft', requireRole('admin'), deleteDraftInvoice);
router.patch('/:id/cancel', requireRole('admin'), cancelInvoice);

module.exports = router;