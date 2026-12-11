const express = require('express');
const router = express.Router();
const {
  getParties,
  getBankDetails,
  createParty,
  updateParty,
  deleteParty,
  getArchivedParties,
  restoreParty,
  addTransaction,
  recordPurchaseBill,
  deleteTransaction
} = require('../controllers/party.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requireRole } = require('../middlewares/role.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/', requirePermission('parties.view'), getParties);
router.get('/archived', requireRole('admin'), getArchivedParties);
router.post('/', requirePermission('parties.create'), createParty);
router.get('/:id/bank-details', requireRole('admin'), getBankDetails);
router.patch('/:id/restore', requireRole('admin'), restoreParty);
router.patch('/:id', requirePermission('parties.edit'), updateParty);
router.delete('/:id', requireRole('admin'), deleteParty);
router.post('/:id/transaction', requirePermission('parties.record'), addTransaction);
router.post('/:id/purchase-bill', requirePermission('parties.record'), recordPurchaseBill);
router.delete('/:partyId/transaction/:txnId', requireRole('admin'), deleteTransaction);

module.exports = router;
