const express = require('express');
const router = express.Router();
const { listExpenses, createExpense, updateExpense, deleteExpense } = require('../controllers/expense.controller');
const { protect } = require('../middlewares/auth.middleware');
const { requireRole } = require('../middlewares/role.middleware');
const { requirePermission } = require('../middlewares/permission.middleware');

router.use(protect);
router.get('/', requirePermission('expenses.view'), listExpenses);
router.post('/', requirePermission('expenses.create'), createExpense);
router.patch('/:id', requireRole('admin'), updateExpense);
router.delete('/:id', requireRole('admin'), deleteExpense);

module.exports = router;
