const express = require('express');
const router = express.Router();
const { getLedger } = require('../controllers/ledger.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/', requirePermission('stock.view'), getLedger);

module.exports = router;