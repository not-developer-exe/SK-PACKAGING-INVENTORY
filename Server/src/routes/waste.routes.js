const express = require('express');
const router = express.Router();
const { getWasteStats, recordScrapSale, recordThakEntry } = require('../controllers/waste.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);

router.get('/', requirePermission('waste.view'), getWasteStats);
router.post('/sale', requirePermission('waste.record'), recordScrapSale);
router.post('/thak-entry', requirePermission('waste.record'), recordThakEntry);

module.exports = router;