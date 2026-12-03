const express = require('express');
const router = express.Router();
const { recordProduction, getProductionRuns } = require('../controllers/production.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/', requirePermission('production.view'), getProductionRuns);
router.post('/', requirePermission('production.record'), recordProduction);

module.exports = router;