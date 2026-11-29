// The developer console is unlocked by listing an account's email in ADMIN_EMAILS.
// Nothing is stored on the user document, so access is decided by the deployment
// environment only: remove the address from the list and the console closes.
const cache = { raw: null, list: [] };

export const adminEmails = () => {
  const raw = process.env.ADMIN_EMAILS || '';
  if (cache.raw !== raw) {
    cache.raw = raw;
    cache.list = raw
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
  }
  return cache.list;
};

export const isAdminEmail = (email) =>
  !!email && adminEmails().includes(String(email).trim().toLowerCase());

export const adminConfigured = () => adminEmails().length > 0;
