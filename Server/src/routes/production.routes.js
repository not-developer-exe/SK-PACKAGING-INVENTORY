const express = require('express');
const router = express.Router();
const { recordProduction, getProductionRuns, getProductionIssueOptions, markReelConsumed } = require('../controllers/production.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/issue-options', requirePermission('production.view'), getProductionIssueOptions);
router.get('/', requirePermission('production.view'), getProductionRuns);
router.post('/', requirePermission('production.record'), recordProduction);
router.post('/reels/:id/consume', requirePermission('production.record'), markReelConsumed);

module.exports = router;