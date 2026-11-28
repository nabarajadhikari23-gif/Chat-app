import 'dotenv/config';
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
import { initSocket } from './socket/socket.js';

const app = express();
const server = http.createServer(app);

// Frontend origins allowed to call this API (comma-separated in .env)
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim());

app.set('trust proxy', 1); // needed for secure cookies / real IPs behind a proxy (nginx, Render, Railway...)

// Security headers
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// CORS: credentials:true lets the browser send/receive the httpOnly cookie
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());

// Used by Docker and hosting platforms to check the server is alive
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/messages', messageRoutes);

// Single-service deployment: if the built frontend is in ./public (the root Dockerfile
// puts it there), this server also serves the website, so one address does everything.
const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
if (fs.existsSync(path.join(publicDir, 'index.html'))) {
  // Built files have hashed names, so browsers can cache them for a long time
  app.use('/assets', express.static(path.join(publicDir, 'assets'), { maxAge: '1y', immutable: true }));
  app.use(express.static(publicDir, { index: false }));
  // React Router: any non-API URL returns index.html
  app.get(/^\/(?!api\/|socket\.io\/).*/, (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}

// 404 for unknown routes
app.use((req, res) => res.status(404).json({ message: 'Route not found' }));

// Central error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ message: 'Server error' });
});

// Attach Socket.io to the same HTTP server
initSocket(server, allowedOrigins);

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
  server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
});

// Stop cleanly when Docker/hosting sends a shutdown signal
process.on('SIGTERM', () => server.close(() => process.exit(0)));
