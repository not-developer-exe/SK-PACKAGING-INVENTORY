const express = require('express');
const router = express.Router();
const { getCuttingRegister, recordCutting } = require('../controllers/reelCutting.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/', requirePermission('reelCutting.view'), getCuttingRegister);
router.post('/', requirePermission('reelCutting.record'), recordCutting);
module.exports = router;
