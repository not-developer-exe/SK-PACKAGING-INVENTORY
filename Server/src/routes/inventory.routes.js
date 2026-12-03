const express = require("express");
const router = express.Router();
const { getLiveReelStock, getStockRegisterOverview } = require("../controllers/inventory.controller");
const { protect } = require("../middlewares/auth.middleware");
const { requirePermission } = require('../middlewares/permission.middleware');
const { getPhysicalReels } = require("../controllers/inventory.controller");

router.use(protect);
router.use((req, res, next) => { req.companyKey = 'sk-packaging'; next(); });
router.get('/register', requirePermission('stock.view'), getStockRegisterOverview);
router.get('/reels', requirePermission('stock.view'), getLiveReelStock);
router.get('/reels/physical', requirePermission('stock.view'), getPhysicalReels);

module.exports = router;
