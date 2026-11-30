import './config/env.js';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';

import connectDB from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import messageRoutes from './routes/messageRoutes.js';
import contactRoutes from './routes/contactRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import pushRoutes from './routes/pushRoutes.js';
import { initSocket } from './socket/socket.js';
import { sanitizeRequest, enforceSameOrigin } from './middleware/security.js';
import { uploadRoot } from './controllers/uploadController.js';

const app = express();
const server = http.createServer(app);
const isProd = process.env.NODE_ENV === 'production';

const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.set('trust proxy', 1);
app.disable('x-powered-by');

const wsOrigins = allowedOrigins.map((origin) => origin.replace(/^http/, 'ws'));

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        scriptSrc: ["'self'"],
        // React writes style attributes, so inline styles have to be allowed
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', ...allowedOrigins],
        // Voice notes and call audio are served by the API, which may sit on
        // another origin during local development.
        mediaSrc: ["'self'", 'blob:', ...allowedOrigins],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", ...allowedOrigins, ...wsOrigins],
        upgradeInsecureRequests: isProd ? [] : null,
      },
    },
  })
);

app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: '128kb' }));
app.use(cookieParser());
app.use(sanitizeRequest);
app.use(enforceSameOrigin(allowedOrigins));

app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// Profile pictures and chat attachments. The names are random and the folder
// only ever contains files this server wrote.
app.use(
  '/uploads',
  (req, res, next) => {
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    res.set('Content-Disposition', 'inline');
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  },
  express.static(uploadRoot, { maxAge: isProd ? '7d' : 0, index: false, dotfiles: 'deny' })
);

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/push', pushRoutes);
// Developer console: every request is checked against ADMIN_EMAILS
app.use('/api/admin', adminRoutes);

// Single-service deployments (the root Dockerfile) put the built site in ./public
const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
if (fs.existsSync(path.join(publicDir, 'index.html'))) {
  app.use('/assets', express.static(path.join(publicDir, 'assets'), { maxAge: '1y', immutable: true }));
  app.use(express.static(publicDir, { index: false }));
  app.get(/^\/(?!api\/|socket\.io\/|uploads\/).*/, (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}

app.use((req, res) => res.status(404).json({ message: 'Route not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ message: 'That file is larger than 8 MB' });
  }
  if (err?.status && err.status < 500) {
    return res.status(err.status).json({ message: err.message });
  }
  // Malformed JSON bodies arrive here too
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid request body' });
  }
  console.error(err);
  res.status(500).json({ message: 'Server error' });
});

initSocket(server, allowedOrigins);

// Number() guards against a stray empty/"0" PORT, which would silently bind a
// random port and leave the app unreachable.
const PORT = Number(process.env.PORT) || 5000;

connectDB().then(() => {
  server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
});

const shutdown = (signal) => {
  console.log(`${signal} received, closing server`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 8000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
