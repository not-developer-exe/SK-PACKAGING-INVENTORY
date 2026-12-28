const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');
const controller = require('../controllers/factoryJobCorrections.controller');

router.use(protect);
router.get('/history', requirePermission('conversion.view'), controller.getFactoryJobHistory);

const stages = [
  ['cutting', 'reelCutting.record'],
  ['corrugation', 'production.record'],
  ['printing', 'reelCutting.record'],
  ['pasting', 'pasting.record'],
  ['rotary', 'conversion.record'],
  ['rs', 'conversion.record'],
  ['stitching', 'conversion.record'],
  ['die-cutting', 'conversion.record']
];
for (const [stage, permission] of stages) {
  router.patch('/' + stage + '/:id', requirePermission(permission), (req, res, next) => {
    req.params.stage = stage;
    next();
  }, controller.updateJob);
  router.delete('/' + stage + '/:id', requirePermission(permission), (req, res, next) => {
    req.params.stage = stage;
    next();
  }, controller.deleteJob);
}

module.exports = router;
