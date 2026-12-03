const express = require('express');
const router = express.Router();
const { recordConversion, getAvailableSheets, getFinishedGoods } = require('../controllers/conversion.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);

router.get('/sheets', requirePermission('conversion.view'), getAvailableSheets);
router.get('/finished-goods', requirePermission('conversion.view'), getFinishedGoods);
router.post('/', requirePermission('conversion.record'), recordConversion);

module.exports = router;