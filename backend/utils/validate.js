// Shared input rules. The server always validates; the client only mirrors these
// so people see mistakes before a round trip.

export const asString = (value) => (typeof value === 'string' ? value : '');

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
export const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
export const USERNAME_RE = /^[a-z0-9._]{3,30}$/;
export const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

export const isEmail = (value) => value.length <= 254 && EMAIL_RE.test(value);

export const isStrongPassword = (value) => value.length <= 200 && PASSWORD_RE.test(value);

export const normalizeEmail = (value) => asString(value).trim().toLowerCase();

export const normalizeUsername = (value) => asString(value).trim().toLowerCase();

// Keeps user input usable inside a RegExp without allowing pattern injection
export const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Longest word a person can submit in a chat message
export const MAX_MESSAGE_LENGTH = 4000;
