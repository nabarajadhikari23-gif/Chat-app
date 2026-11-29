import { adminConfigured, isAdminEmail } from '../utils/admin.js';

// Runs after protect(), so req.user is the signed-in account.
// Being signed in is not enough: the account's email has to be in ADMIN_EMAILS.
export const requireAdmin = (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Not authenticated' });

  if (!adminConfigured()) {
    return res.status(403).json({
      code: 'ADMIN_NOT_CONFIGURED',
      message: 'No admin account is configured. Add ADMIN_EMAILS to the server environment.',
    });
  }

  if (!isAdminEmail(req.user.email)) {
    return res.status(403).json({ message: 'This area is only for the configured admins' });
  }

  return next();
};
