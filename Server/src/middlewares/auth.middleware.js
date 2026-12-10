const jwt = require('jsonwebtoken');
const User = require('../models/User.model');
const { normalizePermissions, NON_ADMIN_ROLES } = require('../config/permissions');

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

exports.protect = async (req, res, next) => {
  try {
    const token = req.cookies?.jwt;
    if (!token) return res.status(401).json({ message: 'Authentication required' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded?.id) return res.status(401).json({ message: 'Invalid session' });

    const user = await User.findById(decoded.id).select('-password');
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Session is no longer valid' });
    }

    // The owner identity is the sole source of administrator privilege.
    // A stale or incorrectly assigned database role cannot grant admin access.
    const ownerEmail = normalizeEmail(process.env.ADMIN_EMAIL || 'official.additya.singh@gmail.com');
    const email = normalizeEmail(user.email);
    if (email === ownerEmail) {
      user.role = 'admin';
    } else {
      user.role = NON_ADMIN_ROLES.includes(user.role) ? user.role : 'accountant';
    }

    user.permissions = normalizePermissions(user.permissions, user.role);
    req.user = user;
    return next();
  } catch (error) {
    if (error.name !== 'JsonWebTokenError' && error.name !== 'TokenExpiredError') {
      console.error('[AUTH] Middleware error:', error.message);
    }
    return res.status(401).json({ message: 'Authentication required' });
  }
};
