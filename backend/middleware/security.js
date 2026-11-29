// Request-level hardening that sits in front of every route.

// Strips Mongo operators from user input so a body like {"email": {"$ne": null}}
// can never reach a query. Keys starting with "$" or containing "." are dropped.
const clean = (value, depth = 0) => {
  if (depth > 8) return undefined;
  if (Array.isArray(value)) return value.map((item) => clean(item, depth + 1));
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor') continue;
      result[key] = clean(item, depth + 1);
    }
    return result;
  }
  return value;
};

export const sanitizeRequest = (req, res, next) => {
  if (req.body && typeof req.body === 'object') req.body = clean(req.body);
  if (req.params && typeof req.params === 'object') req.params = clean(req.params) || {};
  if (req.query && typeof req.query === 'object') {
    const cleaned = clean(req.query) || {};
    // Express 4 makes req.query writable; keep the sanitized copy for controllers.
    Object.defineProperty(req, 'query', { value: cleaned, writable: true, configurable: true });
  }
  next();
};

// Rejects state-changing requests that come from another site. The auth cookie is
// SameSite=Lax/None, so this is the second line of defence against CSRF.
export const enforceSameOrigin = (allowedOrigins) => (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const source = req.get('origin') || req.get('referer');
  if (!source) return next(); // native clients and curl do not send one

  let host;
  try {
    host = new URL(source).origin;
  } catch {
    return res.status(403).json({ message: 'Request blocked' });
  }

  const sameHost = `${req.protocol}://${req.get('host')}`;
  if (host === sameHost || allowedOrigins.includes(host)) return next();

  return res.status(403).json({ message: 'Request blocked' });
};
