const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth.middleware');
const { getOpeningStockSnapshot } = require('../controllers/openingStockSnapshot.controller');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/', requirePermission('stock.view'), getOpeningStockSnapshot);
module.exports = router;
