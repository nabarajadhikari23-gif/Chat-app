#!/usr/bin/env node
// Sets the developer-console allow list in the env files the app actually reads.
//
//   npm run admin -- you@gmail.com          (one or more, comma separated)
//   npm run admin                           (only fill in missing secrets)
//
// The email must be the address the account signed up with. The server checks
// ADMIN_EMAILS on every /api/admin request, so a restart is required afterwards.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TARGETS = [
  { label: 'Docker / compose', file: path.join(root, '.env'), example: path.join(root, '.env.example') },
  { label: 'local backend', file: path.join(root, 'backend', '.env'), example: path.join(root, 'backend', '.env.example') },
];

const SECRET_KEYS = ['JWT_SECRET', 'MESSAGE_ENCRYPTION_KEY'];
const EMAIL_RE = /^[^\s@,]+@[^\s@,]+\.[^\s@,]{2,}$/;

const randomHex = (bytes) => crypto.randomBytes(bytes).toString('hex');

const readLines = (target) => {
  if (!fs.existsSync(target.file)) {
    if (!fs.existsSync(target.example)) {
      throw new Error(`Missing ${path.basename(target.example)} — cannot create ${target.file}`);
    }
    fs.copyFileSync(target.example, target.file);
    console.log(`created ${path.relative(root, target.file)} from ${path.basename(target.example)}`);
  }
  return fs.readFileSync(target.file, 'utf8').split(/\r?\n/);
};

// Replaces "KEY=..." in place, appends it when absent, and keeps the comments intact.
const setKey = (lines, key, value) => {
  const pattern = new RegExp(`^\\s*${key}\\s*=`);
  const index = lines.findIndex((line) => pattern.test(line));
  if (index === -1) {
    lines.push(`${key}=${value}`);
    return;
  }
  lines[index] = `${key}=${value}`;
};

const getKey = (lines, key) => {
  const line = lines.find((entry) => new RegExp(`^\\s*${key}\\s*=`).test(entry));
  if (!line) return '';
  return line.slice(line.indexOf('=') + 1).trim();
};

const rawArgs = process.argv.slice(2).filter((arg) => arg !== '--');
const emails = rawArgs
  .flatMap((arg) => arg.split(','))
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

const invalid = emails.filter((email) => !EMAIL_RE.test(email));
if (invalid.length) {
  console.error(`Not a usable email address: ${invalid.join(', ')}`);
  process.exit(1);
}

let savedTo = [];

for (const target of TARGETS) {
  const lines = readLines(target);

  // Fresh checkouts have empty secrets; fill them so the app can start at all.
  for (const key of SECRET_KEYS) {
    const current = getKey(lines, key);
    if (!current || current === 'change-me-to-a-long-random-string') {
      setKey(lines, key, randomHex(key === 'JWT_SECRET' ? 48 : 32));
      console.log(`generated ${key} for ${path.relative(root, target.file)}`);
    }
  }

  if (emails.length) setKey(lines, 'ADMIN_EMAILS', emails.join(','));

  fs.writeFileSync(target.file, `${lines.join('\n').replace(/\n*$/, '')}\n`, 'utf8');
  savedTo.push(target.label);
  console.log(`${path.relative(root, target.file)} — ADMIN_EMAILS=${getKey(lines, 'ADMIN_EMAILS') || '(empty, console locked)'}`);
}

if (!emails.length) {
  console.log('\nNo email given, so nothing was unlocked.');
  console.log('Run: npm run admin -- the-email-you-signed-up-with@gmail.com');
  process.exit(0);
}

console.log(`\nSaved your admin email to: ${savedTo.join(', ')}.`);
console.log('Now restart the server so it reads the file again:');
console.log('  Docker:  docker compose up -d        (recreates the backend with the new env)');
console.log('  Local:   stop and start "npm run dev:backend"');
console.log('Then sign in with that exact address, hard refresh (Ctrl+Shift+R) and open Settings → Developer console.');
