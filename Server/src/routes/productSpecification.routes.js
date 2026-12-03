const express = require('express');
const router = express.Router();
const {
  getProductSpecifications,
  createProductSpecification,
  updateProductSpecification,
  archiveProductSpecification
} = require('../controllers/productSpecification.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/', requirePermission('products.view'), getProductSpecifications);
router.post('/', requirePermission('products.manage'), createProductSpecification);
router.patch('/:id', requirePermission('products.manage'), updateProductSpecification);
router.delete('/:id', requirePermission('products.manage'), archiveProductSpecification);

module.exports = router;
