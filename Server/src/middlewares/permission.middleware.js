const { normalizePermissions } = require('../config/permissions');

exports.requirePermission = (permission) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: 'Authentication required' });
  }

  // The designated owner administrator always retains full access.
  if (req.user.role === 'admin') return next();

  const permissions = normalizePermissions(req.user.permissions, req.user.role);
  if (permissions[permission] !== true) {
    return res.status(403).json({
      message: 'Your account does not have permission to perform this operation.',
      permission
    });
  }
  return next();
};
