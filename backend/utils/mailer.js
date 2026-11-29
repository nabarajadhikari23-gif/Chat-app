import nodemailer from 'nodemailer';

// SMTP is optional. Without it the app still works: links are written to the server
// log (and, outside production, returned to the client so a developer can continue).
const smtpHost = process.env.SMTP_HOST;
const smtpUser = process.env.SMTP_USER;

export const mailerConfigured = Boolean(smtpHost && smtpUser);

let transporter = null;

const getTransporter = () => {
  if (!mailerConfigured) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: smtpHost,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false') === 'true',
      auth: { user: smtpUser, pass: process.env.SMTP_PASS || '' },
    });
  }
  return transporter;
};

export const appUrl = () => {
  const configured = (process.env.APP_URL || process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim();
  return configured.replace(/\/+$/, '');
};

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const layout = (title, intro, buttonLabel, link, footer) => `
  <div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#f0f2f5;padding:32px 16px">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px;border:1px solid #e5e7eb">
      <h1 style="margin:0 0 8px;font-size:20px;color:#111827">${escapeHtml(title)}</h1>
      <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563">${escapeHtml(intro)}</p>
      <a href="${link}" style="display:inline-block;background:#0d9488;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:10px;font-size:15px;font-weight:600">${escapeHtml(buttonLabel)}</a>
      <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#6b7280">${escapeHtml(footer)}</p>
      <p style="margin:8px 0 0;font-size:12px;line-height:1.6;color:#9ca3af">If the button does not work, paste this address into your browser:<br>${escapeHtml(link)}</p>
    </div>
  </div>
`;

const send = async ({ to, subject, html, devLink, devLabel }) => {
  const transport = getTransporter();
  if (!transport) {
    console.log(`[mail] ${subject} for ${to}`);
    if (devLink) console.log(`[mail] ${devLabel || 'link'}: ${devLink}`);
    return { delivered: false, devLink };
  }
  await transport.sendMail({
    from: process.env.MAIL_FROM || `"Chat" <no-reply@${new URL(appUrl()).hostname}>`,
    to,
    subject,
    html,
  });
  return { delivered: true };
};

export const sendVerificationEmail = async (user, token) => {
  const link = `${appUrl()}/verify-email?token=${token}`;
  return send({
    to: user.email,
    subject: 'Verify your email address',
    html: layout(
      'Confirm your email',
      `Hi ${user.name}, welcome aboard. Confirm this address so your account is fully active. The link expires in 24 hours.`,
      'Verify email',
      link,
      "If you did not create this account you can ignore this message.",
    ),
    devLink: link,
    devLabel: 'verification link',
  });
};

export const sendPasswordResetEmail = async (user, token) => {
  const link = `${appUrl()}/reset-password?token=${token}`;
  return send({
    to: user.email,
    subject: 'Reset your password',
    html: layout(
      'Reset your password',
      `We received a request to reset the password for ${user.email}. This link works for one hour and can only be used once.`,
      'Choose a new password',
      link,
      'If you did not ask for this, no action is needed and your password stays the same.',
    ),
    devLink: link,
    devLabel: 'password reset link',
  });
};

export const sendLoginAlertEmail = async (user, ip) => {
  return send({
    to: user.email,
    subject: 'New sign-in to your account',
    html: layout(
      'New sign-in',
      `Your account was accessed from ${ip || 'an unknown address'}. If this was you, nothing to do.`,
      'Open the app',
      appUrl(),
      'Not you? Change your password and sign out of all sessions from Settings.',
    ),
  });
};
